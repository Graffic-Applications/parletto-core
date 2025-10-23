class ChatRoomChannel < ApplicationCable::Channel
  def subscribed
    # Subscribe to a specific chat room
    chat_room = ChatRoom.find(params[:chat_room_id])
    Rails.logger.info "User #{current_user.id} subscribed to chat room #{chat_room.id}"
    stream_for chat_room
  end

  def unsubscribed
    Rails.logger.info "User #{current_user.id} unsubscribed from chat room"
  end

  def speak(data)
    # Handle incoming messages from the client
    chat_room = ChatRoom.find(params[:chat_room_id])
    message = chat_room.messages.create!(
      content: data["message"],
      user: current_user
    )

    # Broadcast the message to all subscribers of this chat room
    Rails.logger.info "Broadcasting message #{message.id} to chat room #{chat_room.id}"
    ChatRoomChannel.broadcast_to(chat_room, {
      message: render_message(message)
    })
  end

  private

  def render_message(message)
    ApplicationController.render(
      partial: "messages/message",
      locals: { message: message }
    )
  end
end
