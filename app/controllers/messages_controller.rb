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
end
