class ChannelsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :set_channel, only: [ :show, :members ]

  def index
    @channels = current_organization.channels.order(:name)
  end

  def show
    # Track last visited channel for settings back navigation
    session[:last_channel_id] = params[:id]
    membership = current_user.ensure_membership_in(@channel)

    @last_read_at = membership.last_read_at

    # Load only the most recent 20 top-level messages for performance
    @messages = @channel.messages
                         .where(thread_root_id: nil)
                         .includes(:user)
                         .order(created_at: :desc, id: :desc)
                         .limit(20)
                         .reverse
    @oldest_message_id = @messages.first&.id
    @has_more_messages = @oldest_message_id.present? && @channel.messages.where(thread_root_id: nil).where("id < ?", @oldest_message_id).exists?
    @message = Message.new

    @show_new_messages_demarcation = @last_read_at.present? &&
                                     @channel.messages.where(thread_root_id: nil).where("created_at > ?", @last_read_at).exists?

    # Optional deep-link to a thread in this channel
    if params[:thread].present?
      candidate = @channel.messages.find_by(id: params[:thread])
      @open_thread_root_id = candidate&.thread_root_id.nil? ? candidate&.id : candidate&.thread_root_id
    end
  end

  def members
    # Get all organization members who have access to this channel, excluding current user
    members = @channel.users.where.not(id: current_user.id).select(:id, :name, :email).order(:name)

    respond_to do |format|
      format.json { render json: members }
    end
  end

  # Dedicated thread route: /channels/:id/threads/:root_id
  def thread
    # Resolve channel either from explicit :id or derive from the root message
    if params[:id].present?
      @channel = current_organization.channels.find(params[:id])
    else
      root = Message.joins(:channel)
                    .where(id: params[:root_id])
                    .where(channels: { organization_id: current_organization.id })
                    .first!
      @channel = root.channel
      params[:id] = @channel.id
    end
    # Reuse show logic
    session[:last_channel_id] = params[:id]
    membership = current_user.ensure_membership_in(@channel)

    @last_read_at = membership.last_read_at

    # Load only the most recent 20 top-level messages for performance
    @messages = @channel.messages
                         .where(thread_root_id: nil)
                         .includes(:user)
                         .order(created_at: :desc, id: :desc)
                         .limit(20)
                         .reverse
    @oldest_message_id = @messages.first&.id
    @has_more_messages = @oldest_message_id.present? && @channel.messages.where(thread_root_id: nil).where("id < ?", @oldest_message_id).exists?
    @message = Message.new

    @show_new_messages_demarcation = @last_read_at.present? &&
                                     @channel.messages.where(thread_root_id: nil).where("created_at > ?", @last_read_at).exists?

    candidate = @channel.messages.find_by(id: params[:root_id])
    @open_thread_root_id = candidate&.thread_root_id.nil? ? candidate&.id : candidate&.thread_root_id

    render :show
  end

  def create
    @channel = current_organization.channels.build(channel_params)

    if @channel.save
      current_user.ensure_membership_in(@channel)
      broadcast_new_channel_to_organization_members(@channel)

      respond_to do |format|
        format.html { redirect_to @channel, notice: "Channel was successfully created." }
        format.json { render json: { success: true, channel: @channel, redirect_url: channel_path(@channel) } }
      end
    else
      respond_to do |format|
        format.html { render :new }
        format.json { render json: { success: false, errors: @channel.errors.full_messages } }
      end
    end
  end

  private

  def set_channel
    @channel = current_organization.channels.find(params[:id])
  end

  def channel_params
    params.require(:channel).permit(:name)
  end

  def broadcast_new_channel_to_organization_members(channel)
    current_organization.users.find_each do |user|
      NotificationsChannel.broadcast_to(user, {
        type: "new_channel",
        channel_id: channel.id,
        channel_name: channel.name,
        created_at: channel.created_at.iso8601
      })
    end
  end
end
