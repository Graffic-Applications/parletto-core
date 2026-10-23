# A message pinned in its channel (PCORE-128). Any channel member can pin or
# unpin; a message has at most one pin. Deleting the message removes it.
class Pin < ApplicationRecord
  EXCERPT_LENGTH = 140

  belongs_to :message
  belongs_to :channel
  belongs_to :pinned_by, class_name: "User"

  validates :message_id, uniqueness: true
  validate :message_in_channel

  scope :newest_first, -> { order(created_at: :desc, id: :desc) }

  def as_client_json
    {
      id: id,
      message_id: message_id,
      channel_id: channel_id,
      thread_root_id: message.thread_root_id,
      pinned_at: created_at.iso8601,
      pinned_by: { id: pinned_by.id, name: pinned_by.name },
      message: {
        id: message.id,
        excerpt: message.plain_text.to_s.squish.truncate(EXCERPT_LENGTH),
        created_at: message.created_at.iso8601,
        user: { id: message.user.id, name: message.user.name }
      }
    }
  end

  # Tells the channel's members that a pin changed, so their Pinned count and
  # list refresh
  def self.broadcast_change(channel:, message_id:, pinned:)
    count = channel.pins.count
    channel.broadcast_recipients.find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "pin_update",
        channel_id: channel.id,
        message_id: message_id,
        pinned: pinned,
        pin_count: count
      })
    end
  end

  private

  def message_in_channel
    errors.add(:message, "must belong to the channel") if message && message.channel_id != channel_id
  end
end
