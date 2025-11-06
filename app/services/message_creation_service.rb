class MessageCreationService
  def self.create(params:, user:, channel:, organization:)
    message = Message.new(params)
    message.user = user
    message.channel = channel

    # Verify user has access to this channel
    unless user.channel_memberships.exists?(channel: channel)
      return message.tap { |m| m.errors.add(:base, "You don't have access to this channel.") }
    end

    if message.save
      MentionParserService.parse_and_create(message: message, organization: organization, sender_user: user)
      # Unread counts are automatically handled by Message model callbacks via UnreadTracker concern
      MessageNotificationService.broadcast(message: message, organization: organization)
      message
    else
      message
    end
  end
end
