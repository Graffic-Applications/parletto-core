class MessageEditService
  def self.update(message:, params:, user:, organization:)
    new(message: message, params: params, user: user, organization: organization).update
  end

  def initialize(message:, params:, user:, organization:)
    @message = message
    @params = params
    @user = user
    @organization = organization
  end

  def update
    # Verify user owns the message
    unless @message.user_id == @user.id && !@message.app_message?
      return Result.new(success: false, error: "You can only edit your own messages.")
    end

    # Its files may already be purged, and re-parsing would notify mentioned users
    if @message.deleted?
      return Result.new(success: false, errors: [ "Deleted messages can't be edited." ])
    end

    # The message text mirrors the poll question, so editing it would desync the two
    if @message.poll.present?
      return Result.new(success: false, errors: [ "Polls can't be edited." ])
    end

    # Store the old content HTML as a string before updating
    # This prevents the reference from being mutated when the message is saved
    old_content_html = @message.content.body.present? ? @message.content.to_s : ""
    old_text = @message.plain_text.strip

    # Update the message
    @message.assign_attributes(@params)
    # Under a new SECRET_KEY_BASE its file sgids no longer verify, and saving
    # them as they are would purge the files (PCORE-547)
    @message.content.relink_attachments

    # Saved together with the edit history: an attachment the edit removes is
    # purged after commit unless the history entry still embeds it
    saved = Message.transaction do
      next false unless @message.save

      create_edit_history(old_content_html, old_text)
      true
    end

    if saved
      # Re-parse mentions after edit
      MentionParserService.parse_and_create(
        message: @message,
        organization: @organization,
        sender_user: @user
      )

      # Update edited_at timestamp
      @message.update_column(:edited_at, Time.current)

      # Unfurl a new link, or drop the preview of a removed one
      LinkPreviewJob.enqueue_for(@message)

      # Broadcast the update
      broadcast_edit_update

      Result.new(success: true, message: @message)
    else
      Result.new(success: false, errors: @message.errors.full_messages)
    end
  end

  private

  def create_edit_history(old_content_html, old_text)
    # Always create edit history when message is edited
    # The old_content_html is the HTML string that was there before this edit
    # This preserves the original content on first edit, and each subsequent version

    # Compare plain text to detect if content actually changed
    new_text = @message.plain_text.strip

    # Only create history if content actually changed
    return if old_text == new_text

    # Store the old content HTML in edit history
    # ActionText will create a new rich text record from this HTML string
    # This preserves the content that was there before this edit
    MessageEdit.create!(
      message: @message,
      content: old_content_html,
      edited_at: Time.current
    )
  rescue => e
    # Log error but don't fail the edit
    Rails.logger.error("Failed to create edit history: #{e.message}")
    Rails.logger.error(e.backtrace.join("\n"))
  end

  # To many people, from MessageFanoutJob (PCORE-497)
  def broadcast_edit_update
    if MessageNotificationService.fan_out_later?(@message.channel)
      MessageFanoutJob.perform_later(@message, @organization, "edited")
    else
      self.class.broadcast(@message)
    end
  end

  # Frontend will reload the message from the API, so we only need to send IDs
  def self.broadcast(message)
    payload = {
      type: "message_edit",
      message_id: message.id,
      channel_id: message.channel_id
    }
    message.channel.broadcast_recipients.find_each { |user| NotificationBroadcaster.deliver(user: user, payload: payload) }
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
