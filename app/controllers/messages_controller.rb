class MessagesController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  def create
    Rails.logger.info "MessagesController#create called with params: #{params.inspect}"
    @message = Message.new(message_params)
    @message.user = current_user
    @channel = current_organization.channels.find(params[:channel_id])
    @message.channel = @channel

    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      flash[:danger] = "You don't have access to this channel."
      redirect_to channels_path
      return
    end

    if @message.save
      # Parse and create mentions
      create_mentions(@message)

      # Atomically increment unread count for all memberships in this room except the sender
      ChannelMembership.where(channel: @channel)
                        .where.not(user: current_user)
                        .update_all("unread_count = unread_count + 1")

      # Broadcast notification to organization members only
      broadcast_notification_to_organization_members(@message)

      Rails.logger.info "MessagesController: Broadcast completed"

      respond_to do |format|
        format.html { redirect_to @channel }
        format.json { render json: { success: true, message: @message } }
      end
    else
      respond_to do |format|
        format.html { redirect_to @channel, alert: "Message could not be created." }
        format.json { render json: { success: false, errors: @message.errors.full_messages } }
      end
    end
  end

  private

  def message_params
    params.require(:message).permit(:content)
  end

  def render_message(message)
    Rails.logger.info "Rendering message HTML for message #{message.id}"
    html = ApplicationController.render(
      partial: "messages/message",
      locals: { message: message }
    )
    Rails.logger.info "Rendered HTML length: #{html.length}"
    html
  end

  def create_mentions(message)
    content_text = message.content.to_plain_text
    mention_pattern = /@(\w+)/
    mentioned_usernames = content_text.scan(mention_pattern).flatten.uniq

    mentioned_usernames.each do |username|
      # Find user by name in the current organization
      user = current_organization.users.find_by(name: username)
      if user && user != current_user
        # Create mention record
        message.mentions.find_or_create_by(user: user)
        Rails.logger.info "Created mention: #{user.name} mentioned in message #{message.id}"
      end
    end
  end

  def broadcast_notification_to_organization_members(message)
    Rails.logger.info "=== BROADCASTING MESSAGE TO ORGANIZATION MEMBERS ==="
    Rails.logger.info "Message: #{message.content} from #{message.user.name}"

    # Get all organization members for broadcasting
    current_organization.users.find_each do |user|
      if user.id == message.user_id
        # Send to sender with a different type to display in current room
        Rails.logger.info "Sending own_message to user #{user.id}"
        NotificationsChannel.broadcast_to(user, {
          type: "own_message",
          channel_id: message.channel.id,
          channel_name: message.channel.name,
          message_preview: message.content.to_plain_text.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message) # Include the full HTML for display
        })
      else
        # Check if this user was mentioned by looking at the mentions directly
        is_mentioned = message.mentions.exists?(user: user)
        notification_type = is_mentioned ? "mention" : "new_message"

        Rails.logger.info "Sending #{notification_type} to user #{user.id}"
        NotificationsChannel.broadcast_to(user, {
          type: notification_type,
          channel_id: message.channel.id,
          channel_name: message.channel.name,
          message_preview: message.content.to_plain_text.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message), # Include the full HTML for display
          is_mention: is_mentioned
        })
      end
    end

    # Send updated unread counts to all organization members who are not the sender
    current_organization.users.where.not(id: current_user.id).find_each do |user|
      NotificationsChannel.broadcast_to(user, {
        type: "unread_counts",
        counts: user.unread_counts_for_channels
      })
    end

    Rails.logger.info "=== BROADCASTING COMPLETED ==="
  end
end
