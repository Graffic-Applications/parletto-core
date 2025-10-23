class MessagesController < ApplicationController
  before_action :require_login
  
  def create
    @message = Message.new(message_params)
    @message.user = current_user
    @chat_room = ChatRoom.find(params[:chat_room_id])
    @message.chat_room = @chat_room

    if @message.save
      redirect_to @chat_room, notice: 'Message was successfully created.'
    else
      redirect_to @chat_room, alert: 'Message could not be created.'
    end
  end

  private

  def message_params
    params.require(:message).permit(:content)
  end
end
