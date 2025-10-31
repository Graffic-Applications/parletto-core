class MessagesController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /channels/:channel_id/messages
  # Paginated fetch of older top-level messages for a channel
  def index
    @channel = current_organization.channels.find(params[:channel_id])

    # Base scope: top-level messages only, newest first for efficient limiting
    base_scope = @channel.messages
                         .where(thread_root_id: nil)
                         .includes(user: { photo_attachment: :blob })
                         .order(created_at: :desc, id: :desc)

    if params[:before_id].present?
      # Use ID as a simple cursor to fetch older messages
      base_scope = base_scope.where("id < ?", params[:before_id])
    end

    # Fetch one extra to determine if more are available
    page = base_scope.limit(21).to_a
    has_more = page.length > 20
    page = page.first(20)

    # Reverse for chronological display (oldest at top)
    @messages = page.reverse

    html = @messages.map { |m| ApplicationController.render(partial: "messages/message", locals: { message: m }) }.join
    oldest_id = @messages.first&.id

    render json: { success: true, html: html, has_more: has_more, oldest_id: oldest_id }
  end

  def create
    Rails.logger.info "MessagesController#create called with params: #{params.inspect}"
    @message = Message.new(message_params)
    @message.user = current_user
    @channel = current_organization.channels.find(params[:channel_id])
    @message.channel = @channel

    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      flash[:danger] = "You don't have access to this channel."
      redirect_to channels_path
      return
    end

    if @message.save
      # Parse and create mentions
      create_mentions(@message)

      # Atomically increment unread count for all memberships in this room except the sender
      ChannelMembership.where(channel: @channel)
                        .where.not(user: current_user)
                        .update_all("unread_count = unread_count + 1")

      # Broadcast notification to organization members only
      broadcast_notification_to_organization_members(@message)

      Rails.logger.info "MessagesController: Broadcast completed"

      respond_to do |format|
        format.html { redirect_to @channel }
        format.json { render json: { success: true, message: @message } }
      end
    else
      respond_to do |format|
        format.html { redirect_to @channel, alert: "Message could not be created." }
        format.json { render json: { success: false, errors: @message.errors.full_messages } }
      end
    end
  end

  def thread
    @channel = current_organization.channels.find(params[:channel_id])
    @root_message = @channel.messages.find(params[:id])
    unless @root_message.thread_root_id.nil?
      @root_message = @root_message.thread_root_or_self
    end
    @replies = @root_message.replies.includes(user: { photo_attachment: :blob }).order(created_at: :asc).limit(50)

    respond_to do |format|
      format.html do
        render partial: "messages/thread_panel", locals: { channel: @channel, root_message: @root_message, replies: @replies }
      end
      format.json do
        html = ApplicationController.render(partial: "messages/thread_panel", locals: { channel: @channel, root_message: @root_message, replies: @replies })
        render json: { success: true, html: html }
      end
    end
  end

  def replies
    @channel = current_organization.channels.find(params[:channel_id])
    @root_message = @channel.messages.find(params[:id])

    @message = Message.new(message_params)
    @message.user = current_user
    @message.channel = @channel
    @message.thread_root = @root_message

    unless current_user.channel_memberships.exists?(channel: @channel)
      render json: { success: false, error: "No access" }, status: :forbidden and return
    end

    if @message.save
      # Mentions within thread reply
      create_mentions(@message)

      # Ensure participation for sender and root author
      ThreadParticipation.find_or_create_by!(user: current_user, root_message: @root_message)
      ThreadParticipation.find_or_create_by!(user: @root_message.user, root_message: @root_message)

      # Increment unread for other participants
      ThreadParticipation.where(root_message: @root_message).where.not(user: current_user).update_all("unread_count = unread_count + 1")

      broadcast_thread_reply(@root_message, @message)

      respond_to do |format|
        format.html { redirect_to channel_path(@channel) }
        format.json do
          html = ApplicationController.render(partial: "messages/message", locals: { message: @message })
          render json: { success: true, message_id: @message.id, html: html }
        end
      end
    else
      respond_to do |format|
        format.html { redirect_to channel_path(@channel), alert: "Reply could not be created." }
        format.json { render json: { success: false, errors: @message.errors.full_messages } }
      end
    end
  end

  def mark_read
    @channel = current_organization.channels.find(params[:channel_id])
    @root_message = @channel.messages.find(params[:id])
    participation = ThreadParticipation.find_or_create_by!(user: current_user, root_message: @root_message)
    participation.update!(unread_count: 0, last_read_at: Time.current)
    
    # Send updated thread unread count to the client so the badge disappears
    NotificationsChannel.broadcast_to(current_user, {
      type: "thread_unread_counts",
      root_message_id: @root_message.id,
      unread_count: 0
    })
    
    render json: { success: true }
  end

  def toggle_thread_mute
    @channel = current_organization.channels.find(params[:channel_id])
    @root_message = @channel.messages.find(params[:id])
    
    # Ensure it's a root message (thread root)
    unless @root_message.thread_root_id.nil?
      @root_message = @root_message.thread_root_or_self
    end

    participation = ThreadParticipation.find_or_create_by!(user: current_user, root_message: @root_message)
    participation.update!(muted: !participation.muted)
    
    respond_to do |format|
      format.json { render json: { success: true, muted: participation.muted } }
      format.html { redirect_to @channel, notice: participation.muted ? "Thread muted" : "Thread unmuted" }
    end
  end

  def reactions
    @channel = current_organization.channels.find(params[:channel_id])
    @message = @channel.messages.find(params[:id])
    
    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      render json: { success: false, error: "You don't have access to this channel." }, status: :forbidden
      return
    end

    emoji = params[:emoji]
    if emoji.blank?
      render json: { success: false, error: "Emoji is required" }, status: :unprocessable_entity
      return
    end

    # Toggle reaction: create if doesn't exist, delete if exists
    reaction = @message.reactions.find_by(user: current_user, emoji: emoji)
    
    if reaction
      reaction.destroy
      action = "removed"
    else
      reaction = @message.reactions.create!(user: current_user, emoji: emoji)
      action = "added"
    end

    # Broadcast reaction changes
    broadcast_reaction_changes(@message)

    respond_to do |format|
      format.json do
        reactions_html = ApplicationController.render(
          partial: "messages/reactions",
          locals: { message: @message, current_user: current_user }
        )
        render json: {
          success: true,
          action: action,
          reactions_html: reactions_html,
          message_id: @message.id
        }
      end
    end
  end

  def destroy_reaction
    @channel = current_organization.channels.find(params[:channel_id])
    @message = @channel.messages.find(params[:id])
    
    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      render json: { success: false, error: "You don't have access to this channel." }, status: :forbidden
      return
    end

    emoji = params[:emoji]
    reaction = @message.reactions.find_by(user: current_user, emoji: emoji)
    
    if reaction
      reaction.destroy
      broadcast_reaction_changes(@message)
      
      respond_to do |format|
        format.json do
          reactions_html = ApplicationController.render(
            partial: "messages/reactions",
            locals: { message: @message, current_user: current_user }
          )
          render json: {
            success: true,
            reactions_html: reactions_html,
            message_id: @message.id
          }
        end
      end
    else
      render json: { success: false, error: "Reaction not found" }, status: :not_found
    end
  end

  private

  def message_params
    params.require(:message).permit(:content)
  end

  def render_message(message)
    Rails.logger.info "Rendering message HTML for message #{message.id}"
    html = ApplicationController.render(
      partial: "messages/message",
      locals: { message: message }
    )
    Rails.logger.info "Rendered HTML length: #{html.length}"
    html
  end

  def create_mentions(message)
    # Extract mentions from ActionText HTML content
    html_content = message.content.to_s
    Rails.logger.info "=== CREATE_MENTIONS DEBUG ==="
    Rails.logger.info "Message ID: #{message.id}"
    Rails.logger.info "HTML Content: #{html_content.inspect}"
    
    return if html_content.blank?
    
    doc = Nokogiri::HTML::DocumentFragment.parse(html_content)
    
    # Try multiple selectors - Trix might store mentions differently
    mention_spans = doc.css('span.mention')
    Rails.logger.info "Found #{mention_spans.count} mention spans with class 'mention'"
    
    # Also check for spans with mention attribute (Trix custom attribute)
    mention_attrs = doc.css('span[data-trix-attribute="mention"], span[mention]')
    Rails.logger.info "Found #{mention_attrs.count} spans with mention attribute"
    
    # Check for any span containing @
    all_spans = doc.css('span')
    Rails.logger.info "Total spans: #{all_spans.count}"
    all_spans.each_with_index do |span, i|
      if span.text.include?('@')
        Rails.logger.info "Span #{i}: class=#{span['class']}, text=#{span.text.inspect}, attributes=#{span.attributes.keys}"
      end
    end
    
    # Combine both approaches
    all_mentions = mention_spans + mention_attrs
    
    all_mentions.each do |span|
      # Extract text content and remove @ symbol
      mention_text = span.text.strip.gsub(/^@/, '')
      Rails.logger.info "Processing mention text: #{mention_text.inspect}"
      next if mention_text.blank?
      
      # Find user by name in the current organization
      user = current_organization.users.find_by(name: mention_text)
      if user
        Rails.logger.info "Found user: #{user.name} (ID: #{user.id})"
        if user != current_user
          # Create mention record in mentions table
          mention = message.mentions.find_or_create_by(user: user)
          Rails.logger.info "Created/found mention: #{mention.inspect}"
        else
          Rails.logger.info "Skipping self-mention"
        end
      else
        Rails.logger.info "User not found for mention text: #{mention_text.inspect}"
      end
    end
    
    # Fallback: if no mention spans found, try parsing plain text
    # This handles cases where Trix might not persist the mention attribute
    if all_mentions.empty?
      Rails.logger.info "No mention spans found, falling back to plain text parsing"
      content_text = message.content.to_plain_text
      mention_pattern = /@([\w]+(?:\s+[\w]+)*)/
      mentioned_usernames = content_text.scan(mention_pattern).flatten.uniq
      
      mentioned_usernames.each do |username|
        username = username.strip
        next if username.blank?
        
        user = current_organization.users.find_by(name: username)
        if user && user != current_user
          mention = message.mentions.find_or_create_by(user: user)
          Rails.logger.info "Created mention from plain text: #{mention.inspect}"
        end
      end
    end
    
    Rails.logger.info "=== END CREATE_MENTIONS DEBUG ==="
  end

  def broadcast_notification_to_organization_members(message)
    Rails.logger.info "=== BROADCASTING MESSAGE TO ORGANIZATION MEMBERS ==="
    Rails.logger.info "Message: #{message.content} from #{message.user.name}"

    # Get all organization members for broadcasting
    current_organization.users.find_each do |user|
      if user.id == message.user_id
        # Send to sender with a different type to display in current room
        Rails.logger.info "Sending own_message to user #{user.id}"
        NotificationsChannel.broadcast_to(user, {
          type: "own_message",
          channel_id: message.channel.id,
          channel_name: message.channel.name,
          message_preview: message.content.to_plain_text.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message) # Include the full HTML for display
        })
      else
        # Check if this user was mentioned by looking at the mentions directly
        is_mentioned = message.mentions.exists?(user: user)
        
        # Check if channel is muted for this user (mentions bypass mute)
        membership = ChannelMembership.find_by(user: user, channel: message.channel)
        is_muted = membership&.muted || false
        
        # Skip notification if muted and not mentioned
        next if is_muted && !is_mentioned
        
        notification_type = is_mentioned ? "mention" : "new_message"

        Rails.logger.info "Sending #{notification_type} to user #{user.id}"
        NotificationsChannel.broadcast_to(user, {
          type: notification_type,
          channel_id: message.channel.id,
          channel_name: message.channel.name,
          message_preview: message.content.to_plain_text.truncate(50),
          sender_name: message.user.name,
          timestamp: message.created_at.iso8601,
          message_html: render_message(message), # Include the full HTML for display
          is_mention: is_mentioned
        })
      end
    end

    # Send updated unread counts to all organization members who are not the sender
    current_organization.users.where.not(id: current_user.id).find_each do |user|
      NotificationsChannel.broadcast_to(user, {
        type: "unread_counts",
        counts: user.unread_counts_for_channels
      })
    end

    Rails.logger.info "=== BROADCASTING COMPLETED ==="
  end

  def broadcast_thread_reply(root_message, reply)
    root_id = root_message.id
    reply_html = render_message(reply)
    
    # Reload root message to get updated replies_count from counter_cache
    root_message.reload
    updated_replies_count = root_message.replies_count

    # Notify each participant; sender gets own type
    ThreadParticipation.where(root_message_id: root_id).includes(:user).find_each do |tp|
      if tp.user_id == reply.user_id
        NotificationsChannel.broadcast_to(tp.user, {
          type: "own_thread_reply",
          channel_id: reply.channel.id,
          root_message_id: root_id,
          message_preview: reply.content.to_plain_text.truncate(50),
          sender_name: reply.user.name,
          timestamp: reply.created_at.iso8601,
          message_html: reply_html,
          replies_count: updated_replies_count
        })
      else
        # Check if user is mentioned in the reply (mentions bypass mute)
        is_mentioned = reply.mentions.exists?(user: tp.user)
        
        # Check if thread is muted for this user (mentions bypass mute)
        is_muted = tp.muted || false
        
        # Skip notification if muted and not mentioned
        next if is_muted && !is_mentioned
        
        NotificationsChannel.broadcast_to(tp.user, {
          type: "thread_reply",
          channel_id: reply.channel.id,
          root_message_id: root_id,
          message_preview: reply.content.to_plain_text.truncate(50),
          sender_name: reply.user.name,
          timestamp: reply.created_at.iso8601,
          message_html: reply_html,
          replies_count: updated_replies_count
        })

        # Send updated unread count for this thread
        NotificationsChannel.broadcast_to(tp.user, {
          type: "thread_unread_counts",
          root_message_id: root_id,
          unread_count: tp.reload.unread_count
        })
      end
    end
  end

  def broadcast_reaction_changes(message)
    # Reload message to get fresh reactions
    message.reload
    
    # Render reactions HTML
    reactions_html = ApplicationController.render(
      partial: "messages/reactions",
      locals: { message: message }
    )

    # Broadcast to all organization members
    current_organization.users.find_each do |user|
      NotificationsChannel.broadcast_to(user, {
        type: "reaction_update",
        message_id: message.id,
        channel_id: message.channel.id,
        reactions_html: reactions_html
      })
    end
  end
end
