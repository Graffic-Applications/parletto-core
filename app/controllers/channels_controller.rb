class ChannelsController < ApplicationController
  include ApplicationConstants
  include MessagesHelper

  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :set_channel, only: [ :show, :members, :toggle_mute, :join, :leave, :archive, :unarchive, :destroy, :update ]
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

    # Use React layout for SPA
    render html: "", layout: "react"
  end

  def show
    # Track last visited channel for settings back navigation
    session[:last_channel_id] = params[:id]

    # Check if channel is deleted
    if @channel.deleted?
      respond_to do |format|
        format.html { redirect_to channels_path, alert: "This channel has been deleted." }
        format.json { render json: { success: false, errors: [ "This channel has been deleted." ] }, status: :gone }
      end
      return
    end

    membership = @channel.channel_memberships.find_by(user_id: current_user.id)
    unless membership
      respond_to do |format|
        format.html { redirect_to channels_path, alert: "You don't have access to this channel." }
        format.json { render json: { success: false, errors: [ "You don't have access to this channel." ] }, status: :forbidden }
      end
      return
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

    # Use React layout for SPA
    render html: "", layout: "react"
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
      respond_to do |format|
        format.html { redirect_to channels_path, alert: "You don't have access to this channel." }
        format.json { render json: { success: false, errors: [ "You don't have access to this channel." ] }, status: :forbidden }
      end
      return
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

    render html: "", layout: "react"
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
        format.json {
          render json: {
            success: true,
            channel: { id: @channel.id, name: @channel.name },
            redirect_url: channel_path(@channel)
          }
        }
      end
    else
      respond_to do |format|
        format.html { render :new }
        format.json { render_error(errors: @channel.errors.full_messages) }
      end
    end
  end

  def new
    # Renders the channel creation/search interface
    render html: "", layout: "react"
  end

  def new_dm
    # Renders a composer page to pick recipients and start a DM
    render html: "", layout: "react"
  end

  def dm_members
    # Explicitly query users who have an organization_membership for the current organization
    # This ensures we only get users from the current organization, not other organizations
    # The join + where clause ensures we only get users from this specific organization
    members = User.joins(:organization_memberships)
                  .where(organization_memberships: { organization_id: current_organization.id })
                  .where.not(id: current_user.id)
                  .select(:id, :name, :email)
                  .distinct
                  .order(:name)
    render json: members
  end

  def check_existing_dm
    # Handle member_ids which can come as an array or hash-like params (from member_ids[0]=1&member_ids[1]=2)
    member_ids_param = params[:member_ids]
    if member_ids_param.respond_to?(:values)
      # ActionController::Parameters hash-like object
      member_ids = member_ids_param.values.map(&:to_i).uniq
    elsif member_ids_param.is_a?(Array)
      member_ids = member_ids_param.map(&:to_i).uniq
    else
      member_ids = [ member_ids_param.to_i ].uniq.reject(&:zero?)
    end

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

      # NOTE: Returns JSON with message data instead of HTML for React migration
      messages_data = messages.map { |m| message_json_for_channel(m) }

      render json: {
        exists: true,
        channel_id: existing.id,
        messages: messages_data,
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
    # Find all channels in the organization (both member and non-member)
    # Exclude private channels and deleted channels from search results
    # Include archived channels (they are still searchable)
    all_channels = current_organization.channels
      .non_direct
      .not_deleted
      .where.not(kind: Channel.kinds[:private_channel])

    # Get user's channel membership IDs for quick lookup
    user_member_channel_ids = current_user.channel_memberships.pluck(:channel_id).to_set

    # Score and filter channels based on query
    channels_with_scores = all_channels.map do |channel|
      is_member = user_member_channel_ids.include?(channel.id)
      score = query.present? ? calculate_channel_score(channel.name, query) : 50
      { channel: channel, score: score, is_member: is_member }
    end

    # Filter by query if provided
    if query.present?
      channels_with_scores = channels_with_scores.select { |item| item[:score] > 0 }
    end

    # Sort by score descending, then alphabetically
    channels_with_scores.sort_by! { |item| [ -item[:score], item[:channel].name.downcase ] }

    # Limit results
    channels_with_scores = channels_with_scores.first(20)

    channels_data = channels_with_scores.map do |item|
      {
        id: item[:channel].id,
        name: item[:channel].name,
        member_count: item[:channel].channel_memberships.count,
        is_member: item[:is_member],
        archived: item[:channel].archived?,
        archived_at: item[:channel].archived_at&.iso8601
      }
    end

    render json: { channels: channels_data }
  end

  def join
    # Prevent joining private channels - they can only be joined by invitation
    if @channel.private_channel?
      respond_to do |format|
        format.html { redirect_to channels_path, alert: "You cannot join private channels. You must be invited." }
        format.json { render_error(errors: "You cannot join private channels. You must be invited.", status: :forbidden) }
      end
      return
    end

    unless @channel.channel_memberships.exists?(user: current_user)
      ChannelMembership.create!(channel: @channel, user: current_user)
      respond_to do |format|
        format.html { redirect_to @channel, notice: "You've joined ##{@channel.name}" }
        format.json { render json: { success: true, redirect_url: channel_path(@channel) } }
      end
    else
      respond_to do |format|
        format.html { redirect_to @channel, alert: "You're already a member of this channel" }
        format.json { render json: { success: true, redirect_url: channel_path(@channel), message: "You're already a member of this channel" } }
      end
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

  def unarchive
    unless @channel.archived?
      return render_error(errors: "Channel is not archived", status: :unprocessable_entity)
    end

    @channel.update!(archived_at: nil)

    respond_to do |format|
      format.json { render json: { success: true, message: "Channel unarchived successfully" } }
      format.html { redirect_to @channel, notice: "Channel unarchived successfully" }
    end
  end

  def update
    # Only allow adding members for now
    unless params[:member_ids].present?
      return render_error(errors: "No members to add", status: :unprocessable_entity)
    end

    # Ensure user is a member of the channel
    unless @channel.channel_memberships.exists?(user: current_user)
      return render_error(errors: "You must be a member of this channel to add members", status: :forbidden)
    end

    member_ids = Array(params[:member_ids]).map(&:to_i).uniq
    # Ensure all members belong to current organization
    validated_member_ids = current_organization.users.where(id: member_ids).pluck(:id)

    added_count = 0
    newly_added_user_ids = []
    validated_member_ids.each do |user_id|
      # Skip if already a member
      next if @channel.channel_memberships.exists?(user_id: user_id)
      ChannelMembership.create!(channel: @channel, user_id: user_id)
      newly_added_user_ids << user_id
      added_count += 1
    end

    # Broadcast new_channel notification to newly added members so they see it in their sidebar
    if newly_added_user_ids.any?
      newly_added_user_ids.each do |user_id|
        user = User.find(user_id)
        payload = {
          type: "new_channel",
          channel_id: @channel.id,
          channel_name: @channel.name,
          channel_kind: @channel.kind,
          created_at: @channel.created_at.iso8601
        }

        # For DMs, include display name computed for this user
        if @channel.dm?
          other_users = @channel.users.where.not(id: user.id)
          if other_users.size == 1
            payload[:dm_display_name] = other_users.first.name
          else
            payload[:dm_display_name] = other_users.limit(3).map(&:name).join(", ") + (other_users.count > 3 ? ", …" : "")
          end
        end

        NotificationBroadcaster.deliver(user: user, payload: payload)
      end
    end

    respond_to do |format|
      format.json { render json: { success: true, added_count: added_count } }
      format.html { redirect_to @channel, notice: "Added #{added_count} member(s) to the channel" }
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

  def set_time_zone_for_render
    # Set timezone for ApplicationController.render calls
    # This ensures partials render with the correct timezone
    timezone = cookies[:user_timezone] || cookies["user_timezone"]
    if timezone.present?
      begin
        Time.zone = timezone
      rescue ArgumentError => e
        Rails.logger.warn("Invalid timezone '#{timezone}': #{e.message}. Falling back to UTC.")
        Time.zone = "UTC"
      end
    else
      Time.zone = "UTC"
    end
  end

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
    @channel = current_organization.channels.find_by!(id: params[:id])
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

  def message_json_for_channel(message)
    {
      id: message.id,
      content: highlight_mentions(message.get_html_content, organization: current_organization),
      user_id: message.user_id,
      channel_id: message.channel_id,
      thread_root_id: message.thread_root_id,
      created_at: message.created_at.iso8601,
      updated_at: message.updated_at.iso8601,
      edited: message.edited?,
      deleted: message.deleted?,
      deleted_at: message.deleted_at&.iso8601,
      user: {
        id: message.user.id,
        name: message.user.name,
        email: message.user.email,
        photo_url: message.user.photo.attached? ? PresignedUrlService.generate_for_user_photo(user: message.user)&.dig(:url) : nil
      },
      reply_count: message.replies_count || 0,
      reactions: message.reactions_grouped_by_emoji.map do |reaction_data|
        {
          emoji: reaction_data[:emoji],
          users: reaction_data[:users].map { |user| { id: user.id, name: user.name } }
        }
      end
    }
  end

  def calculate_channel_score(channel_name, query)
    channel_lower = channel_name.downcase
    query_lower = query.downcase

    # Exact match (case-insensitive)
    return 100 if channel_lower == query_lower

    # Starts with query
    return 80 if channel_lower.start_with?(query_lower)

    # Contains query
    return 60 if channel_lower.include?(query_lower)

    # Fuzzy match using simple substring similarity
    # Check if all query characters appear in order in channel name
    query_chars = query_lower.chars
    channel_chars = channel_lower.chars
    query_idx = 0

    channel_chars.each do |char|
      if query_idx < query_chars.length && char == query_chars[query_idx]
        query_idx += 1
      end
    end

    # If all query characters found in order, give a score based on how close they are
    if query_idx == query_chars.length
      # Calculate a score based on how spread out the matches are
      # More compact matches score higher
      first_match = channel_lower.index(query_chars.first)
      last_match = channel_lower.rindex(query_chars.last)
      spread = last_match - first_match
      max_spread = channel_lower.length - query_lower.length
      compactness = max_spread > 0 ? (1.0 - (spread.to_f / max_spread)) : 1.0
      return (40 + (compactness * 20)).to_i
    end

    # No match
    0
  end
end
