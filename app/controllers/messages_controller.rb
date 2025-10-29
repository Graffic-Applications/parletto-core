class MessagesController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  def create
    Rails.logger.info "MessagesController#create called with params: #{params.inspect}"
    @message = Message.new(message_params)
    @message.user = current_user
    @chat_room = current_organization.chat_rooms.find(params[:chat_room_id])
    @message.chat_room = @chat_room

    # Verify user has access to this chat room
    unless current_user.chat_room_memberships.exists?(chat_room: @chat_room)
      flash[:danger] = "You don't have access to this chat room."
      redirect_to chat_rooms_path
      return
    end

    if @message.save
      # Atomically increment unread count for all memberships in this room except the sender
      ChatRoomMembership.where(chat_room: @chat_room)
                        .where.not(user: current_user)
                        .update_all("unread_count = unread_count + 1")

      # Broadcast notification to organization members only
      broadcast_notification_to_organization_members(@message)

      Rails.logger.info "MessagesController: Broadcast completed"

      respond_to do |format|
        format.html { redirect_to @chat_room }
        format.json { render json: { success: true, message: @message } }
      end
    else
      respond_to do |format|
        format.html { redirect_to @chat_room, alert: "Message could not be created." }
        format.json { render json: { success: false, errors: @message.errors.full_messages } }
      end
    end
  end

  private

  def message_params
    params.require(:message).permit(:content)
  end

  def render_message(message)
    ApplicationController.render(
      partial: "messages/message",
      locals: { message: message }
    )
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
          room_id: message.chat_room.id,
          room_name: message.chat_room.name,
          message_preview: message.content.to_plain_text.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message) # Include the full HTML for display
        })
      else
        # Send to other users as unread notification
        Rails.logger.info "Sending new_message to user #{user.id}"
        NotificationsChannel.broadcast_to(user, {
          type: "new_message",
          room_id: message.chat_room.id,
          room_name: message.chat_room.name,
          message_preview: message.content.to_plain_text.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message) # Include the full HTML for display
        })
      end
    end

    # Send updated unread counts to all organization members who are not the sender
    current_organization.users.where.not(id: current_user.id).find_each do |user|
      NotificationsChannel.broadcast_to(user, {
        type: "unread_counts",
        counts: user.unread_counts_for_rooms
      })
    end

    Rails.logger.info "=== BROADCASTING COMPLETED ==="
  end
end
