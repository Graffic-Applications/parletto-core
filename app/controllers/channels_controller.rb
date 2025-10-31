class ChannelsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :set_channel, only: [ :show, :members, :toggle_mute ]

  def index
    @channels = current_organization.channels.non_direct.order(:name)
  end

  def show
    # Track last visited channel for settings back navigation
    session[:last_channel_id] = params[:id]
    if @channel.dm?
      membership = @channel.channel_memberships.find_by(user_id: current_user.id)
      unless membership
        redirect_to channels_path, alert: "You don't have access to this conversation." and return
      end
    else
      membership = current_user.ensure_membership_in(@channel)
    end

    @last_read_at = membership.last_read_at
    @membership = membership

    # Load only the most recent 20 top-level messages for performance
    @messages = @channel.messages
                         .where(thread_root_id: nil)
                         .includes(user: { photo_attachment: :blob })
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
    if @channel.dm?
      membership = @channel.channel_memberships.find_by(user_id: current_user.id)
      unless membership
        redirect_to channels_path, alert: "You don't have access to this conversation." and return
      end
    else
      membership = current_user.ensure_membership_in(@channel)
    end

    @last_read_at = membership.last_read_at
    @membership = membership

    # Load only the most recent 20 top-level messages for performance
    @messages = @channel.messages
                         .where(thread_root_id: nil)
                         .includes(user: { photo_attachment: :blob })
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

    # Only check for 1-on-1 DMs (exactly 2 members)
    return render json: { exists: false } if member_ids.size != 2

    existing = current_organization.channels
      .direct_messages
      .joins(:channel_memberships)
      .group("channels.id")
      .having("COUNT(channel_memberships.id) = ?", 2)
      .where(channel_memberships: { user_id: member_ids })
      .to_a
      .find { |ch| ch.user_ids.sort == member_ids.sort }

    if existing
      # Load channel data similar to show action
      membership = current_user.ensure_membership_in(existing)
      last_read_at = membership.last_read_at

      messages = existing.messages
                         .where(thread_root_id: nil)
                         .includes(user: { photo_attachment: :blob })
                         .order(created_at: :desc, id: :desc)
                         .limit(20)
                         .reverse

      oldest_message_id = messages.first&.id
      has_more_messages = oldest_message_id.present? && existing.messages.where(thread_root_id: nil).where("id < ?", oldest_message_id).exists?
      show_new_messages_demarcation = last_read_at.present? && existing.messages.where(thread_root_id: nil).where("created_at > ?", last_read_at).exists?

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
    org_user_ids = current_organization.users.where(id: member_ids).pluck(:id)
    if org_user_ids.sort != member_ids.sort
      render json: { success: false, error: "Invalid members" }, status: :unprocessable_entity and return
    end

    # Try to find an existing DM with exactly this membership set
    existing = current_organization.channels
      .direct_messages
      .joins(:channel_memberships)
      .group("channels.id")
      .having("COUNT(channel_memberships.id) = ?", member_ids.size)
      .where(channel_memberships: { user_id: member_ids })
      .to_a
      .find { |ch| ch.user_ids.sort == member_ids.sort }

    channel = existing
    unless channel
      channel = current_organization.channels.build(kind: :dm)
      if channel.save
        member_ids.each do |uid|
          ChannelMembership.create!(channel: channel, user_id: uid)
        end
      else
        render json: { success: false, errors: channel.errors.full_messages }, status: :unprocessable_entity and return
      end
    end

    # Ensure current user has membership
    current_user.ensure_membership_in(channel)

    # Create first message if content is provided
    if params[:message] && params[:message][:content].present?
      message = Message.new(
        user: current_user,
        channel: channel,
        content: params[:message][:content]
      )

      if message.save
        # Parse and create mentions
        create_mentions(message)

        # Increment unread count for other members
        ChannelMembership.where(channel: channel)
                        .where.not(user: current_user)
                        .update_all("unread_count = unread_count + 1")

        # Broadcast notification
        broadcast_message_notification(message)
      end
    end

    redirect_to channel_path(channel), notice: "Direct message started."
  end

  def toggle_mute
    membership = current_user.channel_memberships.find_by(channel: @channel)
    unless membership
      render json: { success: false, error: "Not a member of this channel" }, status: :forbidden
      return
    end

    membership.update!(muted: !membership.muted)
    
    respond_to do |format|
      format.json { render json: { success: true, muted: membership.muted } }
      format.html { redirect_to @channel, notice: membership.muted ? "Channel muted" : "Channel unmuted" }
    end
  end

  private

  def set_channel
    @channel = current_organization.channels.find(params[:id])
  end

  def channel_params
    params.require(:channel).permit(:name, :kind)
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

  def create_mentions(message)
    # Extract mentions from ActionText HTML content
    # Trix stores mentions as <span class="mention">@username</span>
    html_content = message.content.to_s
    doc = Nokogiri::HTML::DocumentFragment.parse(html_content)
    
    # Find all spans with mention class
    mention_spans = doc.css('span.mention')
    
    mention_spans.each do |span|
      # Extract text content and remove @ symbol
      mention_text = span.text.strip.gsub(/^@/, '')
      next if mention_text.blank?
      
      # Find user by name in the current organization
      user = current_organization.users.find_by(name: mention_text)
      if user && user != current_user
        # Create mention record in mentions table
        message.mentions.find_or_create_by(user: user)
      end
    end
  end

  def broadcast_message_notification(message)
    current_organization.users.find_each do |user|
      if user.id == message.user_id
        NotificationsChannel.broadcast_to(user, {
          type: "own_message",
          channel_id: message.channel.id,
          channel_name: message.channel.name,
          message_preview: message.content.to_plain_text.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message)
        })
      else
        is_mentioned = message.mentions.exists?(user: user)
        
        # Check if channel is muted for this user (mentions bypass mute)
        membership = ChannelMembership.find_by(user: user, channel: message.channel)
        is_muted = membership&.muted || false
        
        # Skip notification if muted and not mentioned
        next if is_muted && !is_mentioned
        
        notification_type = is_mentioned ? "mention" : "new_message"

        NotificationsChannel.broadcast_to(user, {
          type: notification_type,
          channel_id: message.channel.id,
          channel_name: message.channel.name,
          message_preview: message.content.to_plain_text.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message),
          is_mention: is_mentioned
        })
      end
    end

    # Send updated unread counts
    current_organization.users.where.not(id: current_user.id).find_each do |user|
      NotificationsChannel.broadcast_to(user, {
        type: "unread_counts",
        counts: user.unread_counts_for_channels
      })
    end
  end

  def render_message(message)
    ApplicationController.render(
      partial: "messages/message",
      locals: { message: message }
    )
  end
end
