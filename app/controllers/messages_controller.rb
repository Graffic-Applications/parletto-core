class MessagesController < ApplicationController
  include ApplicationConstants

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
    page = base_scope.limit(ApplicationConstants::MESSAGE_PAGE_SIZE_WITH_EXTRA).to_a
    has_more = page.length > ApplicationConstants::MESSAGE_PAGE_SIZE
    page = page.first(ApplicationConstants::MESSAGE_PAGE_SIZE)

    # Reverse for chronological display (oldest at top)
    @messages = page.reverse

    html = @messages.map { |m| ApplicationController.render(partial: "messages/message", locals: { message: m }) }.join
    oldest_id = @messages.first&.id

    render json: { success: true, html: html, has_more: has_more, oldest_id: oldest_id }
  end

  def create
    @channel = current_organization.channels.find(params[:channel_id])

    Rails.logger.info "[MESSAGES_CONTROLLER] Creating message - channel_id: #{@channel.id}, user_id: #{current_user.id}"
    Rails.logger.info "[MESSAGES_CONTROLLER] message_params: #{message_params.inspect}"
    Rails.logger.info "[MESSAGES_CONTROLLER] message[content] length: #{message_params[:content]&.length || 0}"
    Rails.logger.info "[MESSAGES_CONTROLLER] message[content] preview (first 500 chars): #{message_params[:content]&.first(500)}"

    @message = MessageCreationService.create(
      params: message_params,
      user: current_user,
      channel: @channel,
      organization: current_organization
    )

    if @message.persisted?
      Rails.logger.info "[MESSAGES_CONTROLLER] Message created successfully - message_id: #{@message.id}"
      respond_to do |format|
        format.html { redirect_to @channel }
        format.json { render json: { success: true, message: @message } }
      end
    else
      errors = @message.errors.full_messages
      errors = [ "Message could not be created." ] if errors.empty?
      Rails.logger.error "[MESSAGES_CONTROLLER] Message creation failed - errors: #{errors.inspect}"
      @message.errors.each do |error|
        Rails.logger.error "[MESSAGES_CONTROLLER] Error - attribute: #{error.attribute}, type: #{error.type}, message: #{error.message}"
      end
      render_error(errors: errors)
    end
  end

  def thread
    @channel = current_organization.channels.find(params[:channel_id])
    @root_message = @channel.messages.find(params[:id])
    unless @root_message.thread_root_id.nil?
      @root_message = @root_message.thread_root_or_self
    end
    @replies = @root_message.replies.includes(user: { photo_attachment: :blob }).order(created_at: :asc).limit(ApplicationConstants::THREAD_REPLIES_LIMIT)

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

    result = ThreadReplyService.create(
      message: @message,
      user: current_user,
      channel: @channel,
      root_message: @root_message,
      organization: current_organization
    )

    if result.success
      # Get thread participation state for the current user to update UI
      thread_participation = ThreadParticipation.find_by(user: current_user, root_message: @root_message)
      is_muted = thread_participation.nil? ? true : thread_participation.muted
      
      respond_to do |format|
        format.html { redirect_to channel_path(@channel) }
        format.json do
          html = ApplicationController.render(partial: "messages/message", locals: { message: @message })
          render json: { 
            success: true, 
            message_id: @message.id, 
            html: html,
            root_message_id: @root_message.id,
            thread_participation: {
              muted: is_muted
            }
          }
        end
      end
    else
      errors = result.errors || [ result.error ].compact
      errors = [ "Reply could not be created." ] if errors.empty?
      status = result.error == "No access" ? :forbidden : :unprocessable_entity
      render_error(errors: errors, status: status)
    end
  end

  def mark_read
    @channel = current_organization.channels.find(params[:channel_id])
    @root_message = @channel.messages.find(params[:id])
    participation = ThreadParticipation.find_or_create_by!(user: current_user, root_message: @root_message)
    participation.update!(unread_count: 0, last_read_at: Time.current)

    # Send updated thread unread count to the client so the badge disappears
    NotificationBroadcaster.deliver(user: current_user, payload: {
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

    # Check if participation already exists
    participation = ThreadParticipation.find_by(user: current_user, root_message: @root_message)
    
    if participation
      # Toggle existing participation
      participation.update!(muted: !participation.muted)
    else
      # Create new participation with notifications ON (muted=false)
      participation = ThreadParticipation.create!(user: current_user, root_message: @root_message, muted: false)
    end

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
      return render_error(errors: "You don't have access to this channel.", status: :forbidden)
    end

    emoji = params[:emoji]
    if emoji.blank?
      return render_error(errors: "Emoji is required", status: :unprocessable_entity)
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
      return render_error(errors: "You don't have access to this channel.", status: :forbidden)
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
      render_error(errors: "Reaction not found", status: :not_found)
    end
  end

  private

  def message_params
    params.require(:message).permit(:content)
  end

  def render_message(message)
    ApplicationController.render(
      partial: "messages/message",
      locals: { message: message }
    )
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
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "reaction_update",
        message_id: message.id,
        channel_id: message.channel.id,
        reactions_html: reactions_html
      })
    end
  end
end
