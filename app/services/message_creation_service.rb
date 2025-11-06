class MessageCreationService
  def self.create(message:, user:, channel:, organization:)
    new(message: message, user: user, channel: channel, organization: organization).create
  end

  def initialize(message:, user:, channel:, organization:)
    @message = message
    @user = user
    @channel = channel
    @organization = organization
  end

  def create
    @message.user = @user
    @message.channel = @channel

    # Verify user has access to this channel
    unless @user.channel_memberships.exists?(channel: @channel)
      return Result.new(success: false, error: "You don't have access to this channel.")
    end

    if @message.save
      # Parse and create mentions
      MentionParserService.parse_and_create(
        message: @message,
        organization: @organization,
        sender_user: @user
      )

      # Unread counts are now handled by ChannelMembership callbacks
      # Broadcast notification to organization members only
      MessageNotificationService.broadcast(message: @message, organization: @organization)

      Result.new(success: true, message: @message)
    else
      Result.new(success: false, errors: @message.errors.full_messages)
    end
  end

  # Simple result object for service responses
  class Result
    attr_reader :success, :message, :errors, :error

    def initialize(success:, message: nil, errors: nil, error: nil)
      @success = success
      @message = message
      @errors = errors
      @error = error
    end
  end
end
