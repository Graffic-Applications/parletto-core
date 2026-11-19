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
    # An app message is nobody's own, so only owners delete it
    unless (@message.user_id == @user.id && !@message.app_message?) || @user.owner_of?(@organization)
      return Result.new(success: false, error: "You can only delete your own messages.")
    end

    # Off the unread badges that counted it
    unread_retraction = UnreadRetraction.new([ @message ])

    # Soft-delete the message using update_column to bypass validations
    # This is safe because we're only setting deleted_at, not changing content
    Message.transaction do
      unread_retraction.apply!
      @message.update_column(:deleted_at, Time.current)
    end
    @message.reload

    record_moderation

    # A deleted message can't stay pinned
    if @message.pin&.destroy
      Pin.broadcast_change(channel: @message.channel, message_id: @message.id, pinned: false)
    end

    # Nor saved by anyone
    @message.saved_messages.destroy_all

    # Nor listed in its bot's event feed
    @message.reaction_events.delete_all

    # Nor show a link preview, whose thumbnail goes with it
    @message.link_preview&.destroy

    # Its files are already refused by OrganizationFileAccess; this removes them
    PurgeMessageAttachmentsJob.perform_later(@message)

    # Broadcast the deletion
    broadcast_deletion
    unread_retraction.broadcast

    Result.new(success: true, message: @message)
  end

  private

  # An owner deleting someone else's message, or an app message, is logged;
  # an author deleting their own is not. The content is never
  # stored. A direct message has no channel name.
  def record_moderation
    author = @message.author
    return if author == @user

    channel = @message.channel
    AuditEvent.record!(organization: @organization, actor: @user, action: "message_deleted_by_owner",
      target: author, metadata: {
        message_id: @message.id,
        channel_id: channel.id,
        channel_name: channel.dm? ? nil : channel.name,
        author_id: author&.id,
        app_message: @message.app_message?,
        thread_reply: @message.thread_root_id.present?
      })
  end

  def broadcast_deletion
    # Frontend will reload the message from API to get updated deleted state
    @message.channel.broadcast_recipients.find_each do |user|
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
