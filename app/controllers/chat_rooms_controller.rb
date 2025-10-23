class ChatRoomsController < ApplicationController
  before_action :require_login
  before_action :set_chat_room, only: [ :show ]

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
      # Broadcast new room creation to all users
      broadcast_new_room_to_all_users(@chat_room)

      respond_to do |format|
        format.html { redirect_to @chat_room, notice: "Chat room was successfully created." }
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

  def broadcast_new_room_to_all_users(chat_room)
    # Broadcast new room creation to all users
    User.find_each do |user|
      NotificationsChannel.broadcast_to(user, {
        type: "new_room",
        room_id: chat_room.id,
        room_name: chat_room.name,
        created_at: chat_room.created_at.iso8601
      })
    end
  end
end
