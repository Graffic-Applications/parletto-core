class ThreadReplyService
  def self.create(message:, user:, channel:, root_message:, organization:)
    new(
      message: message,
      user: user,
      channel: channel,
      root_message: root_message,
      organization: organization
    ).create
  end

  def initialize(message:, user:, channel:, root_message:, organization:)
    @message = message
    @user = user
    @channel = channel
    @root_message = root_message
    @organization = organization
  end

  def create
    @message.user = @user
    @message.channel = @channel
    @message.thread_root = @root_message

    unless @user.channel_memberships.exists?(channel: @channel)
      return Result.new(success: false, error: "No access")
    end

    if @message.save
      # Mentions within thread reply
      MentionParserService.parse_and_create(
        message: @message,
        organization: @organization,
        sender_user: @user
      )

      # Ensure participation for sender and root author
      ThreadParticipation.find_or_create_by!(user: @user, root_message: @root_message)
      ThreadParticipation.find_or_create_by!(user: @root_message.user, root_message: @root_message)

      # Unread counts are automatically handled by Message model callbacks via UnreadTracker concern
      broadcast_thread_reply

      Result.new(success: true, message: @message)
    else
      Result.new(success: false, errors: @message.errors.full_messages)
    end
  end

  private

  def broadcast_thread_reply
    root_id = @root_message.id
    reply_html = render_message(@message)

    # Reload root message to get updated replies_count from counter_cache
    @root_message.reload
    updated_replies_count = @root_message.replies_count

    # Notify each participant; sender gets own type
    ThreadParticipation.where(root_message_id: root_id).includes(:user).find_each do |tp|
      if tp.user_id == @message.user_id
        NotificationBroadcaster.deliver(user: tp.user, payload: {
          type: "own_thread_reply",
          channel_id: @message.channel.id,
          root_message_id: root_id,
          message_preview: @message.content.to_plain_text.truncate(50),
          sender_name: @message.user.name,
          timestamp: @message.created_at.iso8601,
          message_html: reply_html,
          replies_count: updated_replies_count
        })
      else
        # Check if user is mentioned in the reply (mentions bypass mute)
        is_mentioned = @message.mentions.exists?(user: tp.user)

        # Check if thread is muted for this user (mentions bypass mute)
        is_muted = tp.muted || false

        # Skip notification if muted and not mentioned
        next if is_muted && !is_mentioned

        NotificationBroadcaster.deliver(user: tp.user, payload: {
          type: "thread_reply",
          channel_id: @message.channel.id,
          root_message_id: root_id,
          message_preview: @message.content.to_plain_text.truncate(50),
          sender_name: @message.user.name,
          timestamp: @message.created_at.iso8601,
          message_html: reply_html,
          replies_count: updated_replies_count
        })

        # Send updated unread count for this thread
        NotificationBroadcaster.deliver(user: tp.user, payload: {
          type: "thread_unread_counts",
          root_message_id: root_id,
          unread_count: tp.reload.unread_count
        })
      end
    end
  end

  def render_message(message)
    ApplicationController.render(
      partial: "messages/message",
      locals: { message: message }
    )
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
