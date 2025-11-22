class MessageDeletionService
  def self.delete(message:, user:, organization:)
    new(message: message, user: user, organization: organization).delete
  end

  def initialize(message:, user:, organization:)
    @message = message
    @user = user
    @organization = organization
  end

  def delete
    # Verify user owns the message OR is organization owner
    unless @message.user_id == @user.id || @user.owner_of?(@organization)
      return Result.new(success: false, error: "You can only delete your own messages.")
    end

    # Soft-delete the message using update_column to bypass validations
    # This is safe because we're only setting deleted_at, not changing content
    @message.update_column(:deleted_at, Time.current)
    @message.reload

    # Broadcast the deletion
    broadcast_deletion

    Result.new(success: true, message: @message)
  end

  private

  def broadcast_deletion
    # Broadcast deletion notification to all organization users
    # Frontend will reload the message from API to get updated deleted state
    @organization.users.find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "message_delete",
        message_id: @message.id,
        channel_id: @message.channel.id
      })
    end
  end

  class Result
    attr_reader :success, :message, :error, :errors

    def initialize(success:, message: nil, error: nil, errors: nil)
      @success = success
      @message = message
      @error = error
      @errors = errors || []
    end
  end
end
