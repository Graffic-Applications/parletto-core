class ChannelsController < ApplicationController
  include ApplicationConstants

  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :set_channel, only: [ :show, :members, :toggle_mute, :join, :leave, :archive, :destroy ]
  before_action :check_channel_not_deleted, only: [ :show, :members, :toggle_mute, :join, :leave ]
  before_action :check_can_archive, only: [ :archive ]
  before_action :check_can_delete, only: [ :destroy ]

  def index
    # Show public channels and private channels where user is a member
    # Use @available_channels to avoid overwriting @channels used by sidebar
    # Exclude deleted channels
    @available_channels = current_organization.channels
      .non_direct
      .not_deleted
      .where("kind = ? OR id IN (?)", Channel.kinds[:public_channel], current_user.channel_memberships.select(:channel_id))
      .order(:name)
  end

  def show
    # Track last visited channel for settings back navigation
    session[:last_channel_id] = params[:id]

    # Check if channel is deleted
    if @channel.deleted?
      redirect_to channels_path, alert: "This channel has been deleted." and return
    end

    membership = @channel.channel_memberships.find_by(user_id: current_user.id)
    unless membership
      redirect_to channels_path, alert: "You don't have access to this channel." and return
    end

    @last_read_at = membership.last_read_at
    @membership = membership

    load_channel_messages(@channel)
    @message = Message.new

    @show_new_messages_demarcation = @last_read_at.present? &&
                                     @channel.messages.where(thread_root_id: nil)
                                       .where("created_at > ?", @last_read_at)
                                       .where.not(user_id: current_user.id)
                                       .exists?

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
    membership = @channel.channel_memberships.find_by(user_id: current_user.id)
    unless membership
      redirect_to channels_path, alert: "You don't have access to this channel." and return
    end

    @last_read_at = membership.last_read_at
    @membership = membership

    load_channel_messages(@channel)
    @message = Message.new

    @show_new_messages_demarcation = @last_read_at.present? &&
                                     @channel.messages.where(thread_root_id: nil)
                                       .where("created_at > ?", @last_read_at)
                                       .where.not(user_id: current_user.id)
                                       .exists?

    candidate = @channel.messages.find_by(id: params[:root_id])
    @open_thread_root_id = candidate&.thread_root_id.nil? ? candidate&.id : candidate&.thread_root_id

    render :show
  end

  def create
    @channel = current_organization.channels.build(channel_params)
    @channel.created_by = current_user

    # Set kind based on private checkbox
    if params[:channel] && params[:channel][:private] == "1"
      @channel.kind = :private_channel
    else
      @channel.kind = :public_channel
    end

    if @channel.save
      # Always add the creator
      current_user.ensure_membership_in(@channel)

      # Add selected members if provided
      if params[:member_ids].present?
        member_ids = Array(params[:member_ids]).map(&:to_i).uniq
        # Ensure all members belong to current organization
        validated_member_ids = current_organization.users.where(id: member_ids).pluck(:id)
        validated_member_ids.each do |user_id|
          # Skip creator as they're already added
          next if user_id == current_user.id
          ChannelMembership.find_or_create_by(channel: @channel, user_id: user_id)
        end
      end

      # Only notify members of the channel (not all organization members)
      broadcast_new_channel_to_members(@channel)

      respond_to do |format|
        format.html { redirect_to @channel, notice: "Channel was successfully created." }
        format.json { render json: { success: true, channel: @channel, redirect_url: channel_path(@channel) } }
      end
    else
      respond_to do |format|
        format.html { render :new }
        format.json { render_error(errors: @channel.errors.full_messages) }
      end
    end
  end

  def new_dm
    # Renders a composer page to pick recipients and start a DM
  end

  def dm_members
    members = current_organization.users.where.not(id: current_user.id).select(:id, :name, :email).order(:name)
    render json: members
  end

  def check_existing_dm
    member_ids = Array(params[:member_ids]).map(&:to_i).uniq
    unless member_ids.include?(current_user.id)
      member_ids << current_user.id
    end

    # Check for DMs with exactly these members (works for both 1-on-1 and group DMs)
    # Must have at least 2 members (current user + at least one other)
    return render json: { exists: false } if member_ids.size < 2

    # Find DM channels with exactly these members using model scope
    existing = current_organization.channels
      .direct_messages
      .with_exact_members(member_ids)
      .first

    if existing
      # Load channel data similar to show action
      membership = current_user.ensure_membership_in(existing)
      last_read_at = membership.last_read_at

      messages = existing.messages
                         .where(thread_root_id: nil)
                         .includes(user: { photo_attachment: :blob })
                         .order(created_at: :desc, id: :desc)
                         .limit(ApplicationConstants::MESSAGE_PAGE_SIZE)
                         .reverse

      oldest_message_id = messages.first&.id
      has_more_messages = oldest_message_id.present? && existing.messages.where(thread_root_id: nil).where("id < ?", oldest_message_id).exists?
      show_new_messages_demarcation = last_read_at.present? && existing.messages.where(thread_root_id: nil).where("created_at > ?", last_read_at).where.not(user_id: current_user.id).exists?

      messages_html = messages.map { |m| ApplicationController.render(partial: "messages/message", locals: { message: m }) }.join

      render json: {
        exists: true,
        channel_id: existing.id,
        messages_html: messages_html,
        oldest_message_id: oldest_message_id,
        has_more_messages: has_more_messages,
        show_new_messages_demarcation: show_new_messages_demarcation,
        last_read_at: last_read_at&.iso8601
      }
    else
      render json: { exists: false }
    end
  end

  # Create or find a direct-message channel with given members (including current user)
  def create_dm
    member_ids = Array(params[:member_ids]).map(&:to_i).uniq
    unless member_ids.include?(current_user.id)
      member_ids << current_user.id
    end

    # Ensure all members belong to current organization
    validated_member_ids = current_organization.users.where(id: member_ids).pluck(:id).sort
    if validated_member_ids != member_ids.sort
      return render_error(errors: "Invalid members", status: :unprocessable_entity)
    end

    # Find or create DM channel using model method
    channel = Channel.find_or_create_dm(member_ids, current_organization)

    unless channel
      return render_error(errors: "Failed to create direct message channel", status: :unprocessable_entity)
    end

    # Ensure current user has membership
    current_user.ensure_membership_in(channel)

    # Create first message if content is provided
    message = nil
    if params[:message] && params[:message][:content].present?
      message = MessageCreationService.create(
        params: params[:message].permit(:content),
        user: current_user,
        channel: channel,
        organization: current_organization
      )

      unless message.persisted?
        return render_error(errors: message.errors.full_messages, status: :unprocessable_entity)
      end
    end

    # Broadcast new DM channel to all members
    broadcast_new_channel_to_members(channel)

    respond_to do |format|
      format.html { redirect_to channel_path(channel), notice: "Direct message started." }
      format.json { render json: { success: true, redirect_url: channel_path(channel), channel_id: channel.id } }
    end
  end

  def toggle_mute
    membership = current_user.channel_memberships.find_by(channel: @channel)
    unless membership
      return render_error(errors: "Not a member of this channel", status: :forbidden)
    end

    membership.update!(muted: !membership.muted)

    respond_to do |format|
      format.json { render json: { success: true, muted: membership.muted } }
      format.html { redirect_to @channel, notice: membership.muted ? "Channel muted" : "Channel unmuted" }
    end
  end

  def search
    query = params[:q].to_s.strip
    # Find channels in the organization that the user is NOT a member of
    # Exclude private channels and deleted channels from search results
    # Include archived channels (they are still searchable)
    available_channels = current_organization.channels
      .non_direct
      .not_deleted
      .where.not(kind: Channel.kinds[:private_channel])
      .where.not(id: current_user.channel_memberships.select(:channel_id))
      .order(:name)

    # Filter by search query if provided (case-insensitive for SQLite compatibility)
    if query.present?
      available_channels = available_channels.where("LOWER(name) LIKE ?", "%#{query.downcase}%")
    end

    channels_data = available_channels.limit(20).map do |channel|
      {
        id: channel.id,
        name: channel.name,
        member_count: channel.channel_memberships.count
      }
    end

    render json: { channels: channels_data }
  end

  def join
    # Prevent joining private channels - they can only be joined by invitation
    if @channel.private_channel?
      redirect_to channels_path, alert: "You cannot join private channels. You must be invited." and return
    end

    unless @channel.channel_memberships.exists?(user: current_user)
      ChannelMembership.create!(channel: @channel, user: current_user)
      redirect_to @channel, notice: "You've joined ##{@channel.name}"
    else
      redirect_to @channel, alert: "You're already a member of this channel"
    end
  end

  def leave
    membership = current_user.channel_memberships.find_by(channel: @channel)
    unless membership
      return render_error(errors: "Not a member of this channel", status: :forbidden)
    end

    channel_name = @channel.name
    membership.destroy!

    # Clear association cache to ensure fresh data on next request
    current_user.channel_memberships.reset

    respond_to do |format|
      format.json { render json: { success: true, message: "You've left ##{channel_name}" } }
      format.html { redirect_to channels_path, notice: "You've left ##{channel_name}" }
    end
  end

  def archive
    if @channel.general?
      return render_error(errors: "The General channel cannot be archived", status: :forbidden)
    end

    @channel.update!(archived_at: Time.current)

    respond_to do |format|
      format.json { render json: { success: true, message: "Channel archived successfully" } }
      format.html { redirect_to channels_path, notice: "Channel archived successfully" }
    end
  end

  def destroy
    if @channel.general?
      return render_error(errors: "The General channel cannot be deleted", status: :forbidden)
    end

    @channel.update!(deleted_at: Time.current)

    respond_to do |format|
      format.json { render json: { success: true, message: "Channel deleted successfully" } }
      format.html { redirect_to channels_path, notice: "Channel deleted successfully" }
    end
  end

  private

  def load_channel_messages(channel, limit: ApplicationConstants::MESSAGE_PAGE_SIZE)
    # Load only the most recent top-level messages for performance
    @messages = channel.messages
                       .where(thread_root_id: nil)
                       .includes(user: { photo_attachment: :blob })
                       .order(created_at: :desc, id: :desc)
                       .limit(limit)
                       .reverse
    @oldest_message_id = @messages.first&.id
    @has_more_messages = @oldest_message_id.present? && channel.messages.where(thread_root_id: nil).where("id < ?", @oldest_message_id).exists?
  end

  def set_channel
    @channel = current_organization.channels.find(params[:id])
  end

  def check_channel_not_deleted
    if @channel.deleted?
      respond_to do |format|
        format.json { render_error(errors: "This channel has been deleted", status: :gone) }
        format.html { redirect_to channels_path, alert: "This channel has been deleted" }
      end
    end
  end

  def check_can_archive
    unless @channel.can_be_archived_by?(current_user)
      respond_to do |format|
        format.json { render_error(errors: "You don't have permission to archive this channel", status: :forbidden) }
        format.html { redirect_to @channel, alert: "You don't have permission to archive this channel" }
      end
    end
  end

  def check_can_delete
    unless @channel.can_be_deleted_by?(current_user)
      respond_to do |format|
        format.json { render_error(errors: "You don't have permission to delete this channel", status: :forbidden) }
        format.html { redirect_to @channel, alert: "You don't have permission to delete this channel" }
      end
    end
  end

  def channel_params
    params.require(:channel).permit(:name, :kind)
  end

  def broadcast_new_channel_to_members(channel)
    channel.users.find_each do |user|
      payload = {
        type: "new_channel",
        channel_id: channel.id,
        channel_name: channel.name,
        channel_kind: channel.kind,
        created_at: channel.created_at.iso8601
      }

      # For DMs, include display name computed for this user
      if channel.dm?
        other_users = channel.users.where.not(id: user.id)
        if other_users.size == 1
          payload[:dm_display_name] = other_users.first.name
        else
          payload[:dm_display_name] = other_users.limit(3).map(&:name).join(", ") + (other_users.count > 3 ? ", …" : "")
        end
      end

      NotificationBroadcaster.deliver(user: user, payload: payload)
    end
  end
end
