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

    @messages = @channel.messages.includes(:user).recent.limit(50).reverse
    @message = Message.new

    @show_new_messages_demarcation = @last_read_at.present? &&
                                     @channel.messages.where("created_at > ?", @last_read_at).exists?
  end

  def members
    # Get all organization members who have access to this channel, excluding current user
    members = @channel.users.where.not(id: current_user.id).select(:id, :name, :email).order(:name)

    respond_to do |format|
      format.json { render json: members }
    end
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
