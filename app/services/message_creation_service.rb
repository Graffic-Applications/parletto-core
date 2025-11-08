class MessageCreationService
  def self.create(params:, user:, channel:, organization:)
    Rails.logger.info "[MESSAGE_CREATION_SERVICE] Starting message creation"
    Rails.logger.info "[MESSAGE_CREATION_SERVICE] params keys: #{params.keys.inspect}"
    Rails.logger.info "[MESSAGE_CREATION_SERVICE] content present?: #{params[:content].present?}"
    Rails.logger.info "[MESSAGE_CREATION_SERVICE] content class: #{params[:content].class}"
    
    message = Message.new(params)
    message.user = user
    message.channel = channel

    # Verify user has access to this channel
    unless user.channel_memberships.exists?(channel: channel)
      Rails.logger.error "[MESSAGE_CREATION_SERVICE] User #{user.id} does not have access to channel #{channel.id}"
      return message.tap { |m| m.errors.add(:base, "You don't have access to this channel.") }
    end

    Rails.logger.info "[MESSAGE_CREATION_SERVICE] Before save - message.valid?: #{message.valid?}"
    Rails.logger.info "[MESSAGE_CREATION_SERVICE] Before save - message.errors: #{message.errors.full_messages.inspect}" unless message.valid?
    
    if message.save
      Rails.logger.info "[MESSAGE_CREATION_SERVICE] Message saved successfully - id: #{message.id}"
      MentionParserService.parse_and_create(message: message, organization: organization, sender_user: user)
      
      # Auto-create thread participation for root messages (sender gets notifications by default)
      if message.thread_root_id.nil?
        ThreadParticipation.find_or_create_by!(user: user, root_message: message) do |tp|
          tp.muted = false
        end
      end
      
      # Unread counts are automatically handled by Message model callbacks via UnreadTracker concern
      MessageNotificationService.broadcast(message: message, organization: organization)
      message
    else
      Rails.logger.error "[MESSAGE_CREATION_SERVICE] Message save failed - errors: #{message.errors.full_messages.inspect}"
      message.errors.each do |error|
        Rails.logger.error "[MESSAGE_CREATION_SERVICE] Error - attribute: #{error.attribute}, type: #{error.type}, message: #{error.message}"
      end
      message
    end
  end
end
