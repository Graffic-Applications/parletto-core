# A channel's canvas: one shared rich-text document under the channel's
# Canvas tab, like a Slack canvas. Any member can edit it, one save at a
# time: a save names the version it was based on, and a save based on an
# older one is refused (StaleObjectError, a 409 in the API), so nobody
# overwrites an edit they never saw. Every save is kept as a
# ChannelCanvasRevision for the history.
#
# Versions: a channel with no canvas yet is at 0, the first save makes 1,
# and each save after it adds one (lock_version).
class ChannelCanvas < ApplicationRecord
  # Of the stored HTML, like a long message's worth of attachments and text
  MAX_BODY_BYTES = 256.kilobytes

  belongs_to :channel
  belongs_to :organization
  belongs_to :last_edited_by, class_name: "User", optional: true
  has_many :revisions, class_name: "ChannelCanvasRevision", dependent: :destroy

  has_rich_text :body

  # The version is checked and moved on in save_edit! itself: Rails' own
  # locking would also add one each time the rich text touches the canvas
  self.lock_optimistically = false

  validate :body_within_limit

  # Saves +body+ (Trix HTML) as +user+'s edit of +channel+'s canvas, if
  # +base_version+ is the version it is at now, and records the revision.
  # Raises ActiveRecord::StaleObjectError otherwise, also when someone else
  # created the canvas in the meantime.
  def self.save_edit!(channel:, user:, body:, base_version:)
    transaction do
      canvas = channel.canvas
      if canvas.nil?
        raise ActiveRecord::StaleObjectError.new(channel.build_canvas, "create") unless base_version.zero?

        canvas = channel.create_canvas!(organization: channel.organization, lock_version: 1,
          last_edited_by: user, body: body)
      else
        # One UPDATE checks the version and claims the next one, so of two
        # saves from the same version only the first gets through
        claimed = where(id: canvas.id, lock_version: base_version)
          .update_all(lock_version: base_version + 1, last_edited_by_id: user.id, updated_at: Time.current)
        raise ActiveRecord::StaleObjectError.new(canvas, "update") if claimed.zero?

        canvas.reload.update!(body: body)
      end
      canvas.revisions.create!(editor: user, version: canvas.lock_version, body: canvas.body.body,
        created_at: canvas.updated_at)
      canvas
    end
  rescue ActiveRecord::RecordNotUnique
    # Two first saves at once: the other one made the canvas
    channel.reset_canvas
    raise ActiveRecord::StaleObjectError.new(channel.canvas, "create")
  end

  # Tells the channel's members a new version was saved, so an open canvas
  # can offer to reload. Only the version: members fetch the body themselves.
  def broadcast_update
    channel.broadcast_to_recipients({ type: "canvas_update", channel_id: channel_id, version: lock_version })
  end

  def body_html
    body.to_s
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
