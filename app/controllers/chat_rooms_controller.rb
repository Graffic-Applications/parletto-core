class ChatRoomsController < ApplicationController
  before_action :require_login
  before_action :set_chat_room, only: [:show]

  def index
    @chat_rooms = ChatRoom.all
  end

  def show
    @messages = @chat_room.messages.includes(:user).recent.limit(50).reverse
    @message = Message.new
  end

  def create
    @chat_room = ChatRoom.new(chat_room_params)
    
    if @chat_room.save
      respond_to do |format|
        format.html { redirect_to @chat_room, notice: 'Chat room was successfully created.' }
        format.json { render json: { success: true, chat_room: @chat_room, redirect_url: chat_room_path(@chat_room) } }
      end
    else
      respond_to do |format|
        format.html { render :new }
        format.json { render json: { success: false, errors: @chat_room.errors.full_messages } }
      end
    end
  end

  private

  def set_chat_room
    @chat_room = ChatRoom.find(params[:id])
  end

  def chat_room_params
    params.require(:chat_room).permit(:name)
  end
end
