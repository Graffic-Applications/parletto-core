# A member's unsent composer text in a channel or DM (parent_message nil)
# or a thread (parent_message is its root), saved so it follows them to
# their other devices. Private to its author: only their own
# NotificationsChannel stream hears about it, and it is in no search or
# export. Sending the message removes it (Api::V1::MessagesController).
#
# body is the composer's HTML without attachments (serializeDraft in
# useDraft.ts), cleaned with the allow-list ActionText renders messages with.
class Draft < ApplicationRecord
  # Text plus Trix's markup; a message holds at most MAX_MESSAGE_LENGTH
  # characters, so this leaves plenty of room for the markup
  MAX_BODY_BYTES = 64.kilobytes

  belongs_to :user
  belongs_to :organization
  belongs_to :channel
  belongs_to :parent_message, class_name: "Message", optional: true

  before_validation :sanitize_body, if: :will_save_change_to_body?

  validates :body, presence: true
  validate :body_size
  validate :parent_in_channel

  # The drafts the user can still see in the organization: in channels and
  # DMs they are a member of that aren't deleted, and threads whose root
  # isn't deleted
  def self.visible_to(user, organization)
    channels = organization.channels.not_deleted
      .where(id: user.channel_memberships.select(:channel_id))
    where(user: user, organization: organization, channel_id: channels.select(:id))
      .left_joins(:parent_message).where(messages: { deleted_at: nil })
  end

  # Saves the user's draft for the channel or thread, or removes it when
  # body has no text (then nil). Tells the user's other tabs and devices either way.
  def self.save_for(user:, channel:, parent_message: nil, body:)
    if Message.plain_text_for(body.to_s).to_s.gsub(/[[:space:]]/, "").empty?
      discard_for(user: user, channel: channel, parent_message: parent_message)
      return nil
    end

    draft = find_or_initialize_by(user: user, channel: channel, parent_message: parent_message)
    draft.organization = channel.organization
    draft.body = body
    # Unchanged text still counts as the latest write
    draft.touch if draft.persisted? && !draft.changed?
    draft.save!
    draft.broadcast
    draft
  rescue ActiveRecord::RecordNotUnique
    # The same save from another tab at the same moment
    retry
  end

  # Removes the user's draft for the channel or thread, if any; true when
  # there was one
  def self.discard_for(user:, channel:, parent_message: nil)
    draft = find_by(user: user, channel: channel, parent_message: parent_message)
    return false unless draft

    draft.destroy!
    broadcast_removed(user: user, channel: channel, parent_message_id: parent_message&.id)
    true
  end

  def self.broadcast_removed(user:, channel:, parent_message_id:)
    NotificationBroadcaster.deliver(user: user, payload: {
      type: "draft_update",
      organization_id: channel.organization_id,
      channel_id: channel.id,
      parent_message_id: parent_message_id,
      body: nil,
      updated_at: Time.current.iso8601(3)
    })
  end

  def broadcast
    NotificationBroadcaster.deliver(user: user, payload: as_client_json.merge(type: "draft_update"))
  end

  # ActionText's sanitizer and allow-list, as messages are rendered with
  def self.content_helper
    @content_helper ||= Class.new { include ActionText::ContentHelper }.new
  end

  def as_client_json
    {
      organization_id: organization_id,
      channel_id: channel_id,
      parent_message_id: parent_message_id,
      body: body,
      updated_at: updated_at.iso8601(3)
    }
  end

  private

  def sanitize_body
    helper = self.class.content_helper
    self.body = helper.sanitizer.sanitize(body.to_s,
      tags: helper.sanitizer_allowed_tags, attributes: helper.sanitizer_allowed_attributes)
  end

  def body_size
    errors.add(:body, "is too long") if body.to_s.bytesize > MAX_BODY_BYTES
  end

  def parent_in_channel
    return if parent_message.nil?

    errors.add(:parent_message, "must be in the channel") if parent_message.channel_id != channel_id
  end
end
