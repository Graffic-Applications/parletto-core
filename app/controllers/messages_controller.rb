class MessagesController < ApplicationController
  before_action :require_login

  def create
    Rails.logger.info "MessagesController#create called with params: #{params.inspect}"
    @message = Message.new(message_params)
    @message.user = current_user
    @chat_room = ChatRoom.find(params[:chat_room_id])
    @message.chat_room = @chat_room

    if @message.save
      # Broadcast the message to all subscribers of this chat room
      Rails.logger.info "MessagesController: Broadcasting message #{@message.id} to chat room #{@chat_room.id}"
      ChatRoomChannel.broadcast_to(@chat_room, {
        message: render_message(@message)
      })

      # Broadcast notification to all users for unread count updates
      broadcast_notification_to_all_users(@message)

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

  def broadcast_notification_to_all_users(message)
    # Get all users for broadcasting (in production, you might want to optimize this)
    User.find_each do |user|
      if user.id == message.user_id
        # Send to sender with a different type to display in current room
        NotificationsChannel.broadcast_to(user, {
          type: "own_message",
          room_id: message.chat_room.id,
          room_name: message.chat_room.name,
          message_preview: message.content.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message) # Include the full HTML for display
        })
      else
        # Send to other users as unread notification
        NotificationsChannel.broadcast_to(user, {
          type: "new_message",
          room_id: message.chat_room.id,
          room_name: message.chat_room.name,
          message_preview: message.content.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message) # Include the full HTML for display
        })
      end
    end
  end
end
