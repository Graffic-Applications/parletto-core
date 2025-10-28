class ChatRoomsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :set_chat_room, only: [ :show ]

  def index
    @chat_rooms = current_organization.chat_rooms.order(:name)
  end

  def show
    # Ensure user is a member of this chat room
    membership = current_user.ensure_membership_in(@chat_room)

    # Store the last_read_at timestamp before marking as read
    @last_read_at = membership.last_read_at

    # Don't mark as read here - let the client-side JavaScript handle it
    # when the page is actually visible

    @messages = @chat_room.messages.includes(:user).recent.limit(50).reverse
    @message = Message.new

    # Determine if we should show the "new messages" demarcation
    # Show demarcation if there were messages after the user's last visit
    @show_new_messages_demarcation = @last_read_at.present? &&
                                     @chat_room.messages.where("created_at > ?", @last_read_at).exists?
  end

  def create
    @chat_room = current_organization.chat_rooms.build(chat_room_params)

    if @chat_room.save
      # Make the creator a member of the room
      current_user.ensure_membership_in(@chat_room)

      # Broadcast new room creation to organization members
      broadcast_new_room_to_organization_members(@chat_room)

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
    @chat_room = current_organization.chat_rooms.find(params[:id])
  end

  def chat_room_params
    params.require(:chat_room).permit(:name)
  end

  def broadcast_new_room_to_organization_members(chat_room)
    # Broadcast new room creation to organization members only
    current_organization.users.find_each do |user|
      NotificationsChannel.broadcast_to(user, {
        type: "new_room",
        room_id: chat_room.id,
        room_name: chat_room.name,
        created_at: chat_room.created_at.iso8601
      })
    end
  end
end
