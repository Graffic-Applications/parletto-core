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

    # Ensure timezone is set for rendering
    set_time_zone_for_render
    html = @messages.map { |m| ApplicationController.render(partial: "messages/message", locals: { message: m }) }.join
    oldest_id = @messages.first&.id

    render json: { success: true, html: html, has_more: has_more, oldest_id: oldest_id }
  end

  def create
    @channel = current_organization.channels.find_by(id: params[:channel_id])
    unless @channel
      return render_error(errors: "Channel not found", status: :not_found)
    end

    @message = MessageCreationService.create(
      params: message_params,
      user: current_user,
      channel: @channel,
      organization: current_organization
    )

    if @message.persisted?
      respond_to do |format|
        format.html { redirect_to @channel }
        format.json do
          # Ensure timezone is set for rendering
          set_time_zone_for_render
          html = ApplicationController.render(
            partial: "messages/message",
            locals: { message: @message }
          )
          render json: { success: true, message: @message, html: html }
        end
      end
    else
      errors = @message.errors.full_messages
      errors = [ "Message could not be created." ] if errors.empty?
      status = errors.any? { |e| e.include?("access") } ? :forbidden : :unprocessable_entity
      render_error(errors: errors, status: status)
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
        set_time_zone_for_render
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
          set_time_zone_for_render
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
        set_time_zone_for_render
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
          set_time_zone_for_render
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

  def update
    @channel = current_organization.channels.find(params[:channel_id])
    @message = @channel.messages.find(params[:id])

    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      return render_error(errors: "You don't have access to this channel.", status: :forbidden)
    end

    result = MessageEditService.update(
      message: @message,
      params: message_params,
      user: current_user,
      organization: current_organization
    )

    if result.success
      respond_to do |format|
        format.html { redirect_to @channel }
        format.json do
          set_time_zone_for_render
          html = ApplicationController.render(
            partial: "messages/message",
            locals: { message: @message }
          )
          render json: { success: true, message: @message, html: html }
        end
      end
    else
      errors = result.errors || [ result.error ].compact
      errors = [ "Message could not be updated." ] if errors.empty?
      status = result.error == "You can only edit your own messages." ? :forbidden : :unprocessable_entity
      render_error(errors: errors, status: status)
    end
  end

  def edit_form
    @channel = current_organization.channels.find(params[:channel_id])
    @message = @channel.messages.find(params[:id])

    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      return render_error(errors: "You don't have access to this channel.", status: :forbidden)
    end

    # Verify user owns the message
    unless @message.user_id == current_user.id
      return render_error(errors: "You can only edit your own messages.", status: :forbidden)
    end

    respond_to do |format|
      format.html do
        render partial: "messages/edit_form_dialog", locals: { message: @message }
      end
      format.json do
        set_time_zone_for_render
        html = ApplicationController.render(
          partial: "messages/edit_form_dialog",
          locals: { message: @message }
        )
        render json: { success: true, html: html }
      end
    end
  end

  def edit_history
    @channel = current_organization.channels.find(params[:channel_id])
    @message = @channel.messages.find(params[:id])

    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      return render_error(errors: "You don't have access to this channel.", status: :forbidden)
    end

    @edits = @message.message_edits.ordered

    respond_to do |format|
      format.html do
        render partial: "messages/edit_history", locals: { message: @message, edits: @edits }
      end
      format.json do
        set_time_zone_for_render
        html = ApplicationController.render(
          partial: "messages/edit_history",
          locals: { message: @message, edits: @edits }
        )
        render json: { success: true, html: html }
      end
    end
  end

  def show
    @channel = current_organization.channels.find(params[:channel_id])
    @message = @channel.messages.find(params[:id])

    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      return render_error(errors: "You don't have access to this channel.", status: :forbidden)
    end

    # Only allow organization owners to view deleted message content
    unless current_user.owner_of?(current_organization)
      return render_error(errors: "Only organization owners can view deleted message content.", status: :forbidden)
    end

    respond_to do |format|
      format.json do
        # Render the message content HTML with mentions highlighted using the helper
        # Pass current_organization explicitly since ApplicationController.helpers doesn't have access to session
        content_html = ApplicationController.helpers.highlight_mentions(@message.content, organization: current_organization)

        render json: {
          success: true,
          message: {
            id: @message.id,
            content: content_html,
            user: {
              name: @message.user.name
            },
            created_at: @message.created_at.iso8601
          }
        }
      end
    end
  end

  def destroy
    @channel = current_organization.channels.find(params[:channel_id])
    @message = @channel.messages.find(params[:id])

    # Verify user has access to this channel
    unless current_user.channel_memberships.exists?(channel: @channel)
      return render_error(errors: "You don't have access to this channel.", status: :forbidden)
    end

    result = MessageDeletionService.delete(
      message: @message,
      user: current_user,
      organization: current_organization
    )

    if result.success
      # Reload message to get updated deleted_at
      @message.reload

      respond_to do |format|
        format.html { redirect_to @channel }
        format.json do
          html = ApplicationController.render(
            partial: "messages/message",
            locals: { message: @message, current_user: current_user }
          )
          render json: { success: true, message: @message, html: html }
        end
      end
    else
      errors = result.errors || [ result.error ].compact
      errors = [ "Message could not be deleted." ] if errors.empty?
      status = result.error == "You can only delete your own messages." ? :forbidden : :unprocessable_entity
      render_error(errors: errors, status: status)
    end
  end

  private

  def message_params
    params.require(:message).permit(:content)
  end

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

  def render_message(message)
    set_time_zone_for_render
    ApplicationController.render(
      partial: "messages/message",
      locals: { message: message }
    )
  end



  def broadcast_reaction_changes(message)
    # Reload message to get fresh reactions
    message.reload

    # Ensure timezone is set for rendering
    set_time_zone_for_render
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
