# A document under a channel's Docs tab, like a Slack canvas in a channel: a
# title and a shared rich-text body. A channel has as many as its members
# make. Any member can edit one, one save at a time: a save names the version
# it was based on, and a save based on an older one is refused
# (StaleObjectError, a 409 in the API), so nobody overwrites an edit they
# never saw. Every save is kept as a ChannelDocumentRevision for the history.
#
# Versions: creating a document makes version 1 and each save after it adds
# one (lock_version).
#
# Before documents, a channel had one canvas. The old canvas API
# (ChannelCanvasesController) still works on the channel's first document,
# and a canvas saved there for the first time becomes a document titled
# "Canvas", as the upgrade did with every existing one.
class ChannelDocument < ApplicationRecord
  # Of the stored HTML, like a long message's worth of attachments and text
  MAX_BODY_BYTES = 256.kilobytes
  MAX_TITLE_LENGTH = 120
  CANVAS_TITLE = "Canvas"

  belongs_to :channel
  belongs_to :organization
  belongs_to :created_by, class_name: "User", optional: true
  belongs_to :last_edited_by, class_name: "User", optional: true
  has_many :revisions, class_name: "ChannelDocumentRevision", dependent: :destroy

  has_rich_text :body

  # The version is checked and moved on in save_edit! itself: Rails' own
  # locking would also add one each time the rich text touches the document
  self.lock_optimistically = false

  normalizes :title, with: ->(title) { title.squish }

  validates :title, presence: true, length: { maximum: MAX_TITLE_LENGTH }
  validate :body_within_limit

  # Oldest first: the order of the Docs list, and the first one is the canvas
  scope :ordered, -> { order(:created_at, :id) }

  # Makes +user+'s new document in +channel+ at version 1, with its revision
  def self.create_for!(channel:, user:, title:, body: "")
    transaction do
      document = channel.documents.create!(organization: channel.organization, title: title, body: body,
        created_by: user, last_edited_by: user, lock_version: 1)
      document.record_revision!(user)
      document
    end
  end

  # The old canvas API's save: +user+'s edit of +channel+'s first document
  # from +base_version+, where a channel without one is at version 0 and its
  # first save makes a "Canvas" document. Raises StaleObjectError as
  # save_edit! does, also when someone else made the first one meanwhile.
  def self.save_canvas_edit!(channel:, user:, body:, base_version:)
    transaction do
      document = channel.documents.ordered.first
      if document.nil?
        # Two first saves wait for each other here, so only one makes it
        Channel.lock.find(channel.id)
        document = channel.documents.ordered.first
      end
      next document.save_edit!(user: user, body: body, base_version: base_version) if document
      raise ActiveRecord::StaleObjectError.new(channel.documents.build, "create") unless base_version.zero?

      create_for!(channel: channel, user: user, title: CANVAS_TITLE, body: body)
    end
  end

  # Saves +user+'s edit, a new +body+ (Trix HTML) and/or +title+ (nil keeps
  # it), if +base_version+ is the version it is at now, and records the
  # revision. Raises ActiveRecord::StaleObjectError otherwise.
  def save_edit!(user:, base_version:, body: nil, title: nil)
    transaction do
      # One UPDATE checks the version and claims the next one, so of two
      # saves from the same version only the first gets through
      claimed = self.class.where(id: id, lock_version: base_version)
        .update_all(lock_version: base_version + 1, last_edited_by_id: user.id, updated_at: Time.current)
      raise ActiveRecord::StaleObjectError.new(self, "update") if claimed.zero?

      reload
      changes = { body: body, title: title }.compact
      update!(changes) if changes.any?
      record_revision!(user)
      self
    end
  end

  def record_revision!(user)
    revisions.create!(editor: user, version: lock_version, body: body&.body&.to_html.to_s, created_at: updated_at)
  end

  # Tells the channel's members a document was made, saved or deleted, so
  # the Docs list refreshes and an open document can offer to reload. Only
  # the version: members fetch the body themselves.
  def broadcast_update(deleted: false)
    payload = { type: "document_update", channel_id: channel_id, document_id: id, version: lock_version }
    payload[:deleted] = true if deleted
    channel.broadcast_to_recipients(payload)
  end

  # Whoever may delete any document in +channel+: its creator and
  # organization owners, as for archiving
  def self.channel_managed_by?(channel, user)
    channel.created_by_id == user.id || user.owner_of?(channel.organization)
  end

  # Who may delete it (a member, the caller checks): whoever made it, or
  # one who manages the channel. +manages_channel+ is that answer if the
  # caller already has it, for a list.
  def deletable_by?(user, manages_channel: nil)
    return false if user.nil?
    return true if created_by_id == user.id

    manages_channel.nil? ? self.class.channel_managed_by?(channel, user) : manages_channel
  end

  def body_bytesize
    body&.body&.to_html.to_s.bytesize
  end

  private

  def body_within_limit
    return if body_bytesize <= MAX_BODY_BYTES

    errors.add(:body, "is too long (maximum is #{MAX_BODY_BYTES / 1.kilobyte} KB)")
  end
end
