class MessageNotificationService
  def self.broadcast(message:, organization:)
    new(message: message, organization: organization).broadcast
  end

  def initialize(message:, organization:)
    @message = message
    @organization = organization
    @sender = message.user
  end

  def broadcast
    broadcast_message_notifications
    broadcast_unread_counts
  end

  private

  attr_reader :message, :organization, :sender

  def broadcast_message_notifications
    organization.users.find_each do |user|
      if user.id == sender.id
        broadcast_own_message(user)
      else
        next if should_skip_notification?(user)

        broadcast_notification_for_user(user)
      end
    end
  end

  def broadcast_own_message(user)
    NotificationBroadcaster.deliver(user: user, payload: {
      type: "own_message",
      channel_id: message.channel.id,
      channel_name: message.channel.name,
      message_preview: message.content.to_plain_text.truncate(50),
      sender_name: sender.name,
      timestamp: message.created_at.iso8601,
      message_html: render_message
    })
  end

  def broadcast_notification_for_user(user)
    is_mentioned = message.mentions.exists?(user: user)
    notification_type = is_mentioned ? "mention" : "new_message"

    NotificationBroadcaster.deliver(user: user, payload: {
      type: notification_type,
      channel_id: message.channel.id,
      channel_name: message.channel.name,
      message_preview: message.content.to_plain_text.truncate(50),
      sender_name: sender.name,
      timestamp: message.created_at.iso8601,
      message_html: render_message,
      is_mention: is_mentioned
    })
  end

  def should_skip_notification?(user)
    is_mentioned = message.mentions.exists?(user: user)
    membership = ChannelMembership.find_by(user: user, channel: message.channel)
    is_muted = membership&.muted || false

    # Skip notification if muted and not mentioned (mentions bypass mute)
    is_muted && !is_mentioned
  end

  def broadcast_unread_counts
    organization.users.where.not(id: sender.id).find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "unread_counts",
        counts: user.unread_counts_for_channels
      })
    end
  end

  def render_message
    ApplicationController.render(
      partial: "messages/message",
      locals: { message: message }
    )
  end
end
