class ChatRoomsController < ApplicationController
  before_action :require_login
  before_action :set_chat_room, only: [ :show ]

  def index
    @chat_rooms = ChatRoom.all
  end

  def show
    # Ensure user is a member of this chat room
    membership = current_user.ensure_membership_in(@chat_room)

    # Mark room as read when user enters
    membership.mark_as_read!

    # Broadcast updated unread counts to the user
    NotificationsChannel.broadcast_to(current_user, {
      type: "unread_counts",
      counts: current_user.unread_counts_for_rooms
    })

    @messages = @chat_room.messages.includes(:user).recent.limit(50).reverse
    @message = Message.new
  end

  def create
    @chat_room = ChatRoom.new(chat_room_params)

    if @chat_room.save
      # Make the creator a member of the room
      current_user.ensure_membership_in(@chat_room)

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
