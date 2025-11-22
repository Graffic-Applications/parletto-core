class MessagesController < ApplicationController
  include ApplicationConstants
  include MessagesHelper

  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /channels/:channel_id/messages
  # NOTE: Kept for mention_autocomplete_controller.js (Phase 5.1 - not yet migrated)
  # TODO: Remove after migrating mention_autocomplete_controller to use API endpoint
  def index
    @channel = current_organization.channels.find(params[:channel_id])

    # Base scope: top-level messages only, newest first for efficient limiting
    base_scope = @channel.messages
                         .where(thread_root_id: nil)
                         .includes(user: { photo_attachment: :blob })
                         .order(created_at: :desc, id: :desc)

    if params[:before_id].present?
      base_scope = base_scope.where("id < ?", params[:before_id])
    end

    page = base_scope.limit(ApplicationConstants::MESSAGE_PAGE_SIZE_WITH_EXTRA).to_a
    has_more = page.length > ApplicationConstants::MESSAGE_PAGE_SIZE
    page = page.first(ApplicationConstants::MESSAGE_PAGE_SIZE)
    @messages = page.reverse
    oldest_id = @messages.first&.id

    # Return JSON with message data (no HTML rendering)
    render json: { 
      success: true, 
      messages: @messages.map { |m| message_json(m) },
      has_more: has_more, 
      oldest_id: oldest_id 
    }
  end

  # REMOVED: create action - Use /api/v1/channels/:channel_id/messages instead
  # REMOVED: thread action - Use /api/v1/channels/:channel_id/messages/:id/thread instead
  # REMOVED: thread action - Use /api/v1/channels/:channel_id/messages/:id/thread instead
  # REMOVED: replies action - Use /api/v1/channels/:channel_id/messages/:id/replies instead

  def mark_read
    @channel = current_organization.channels.find(params[:channel_id])
    @root_message = @channel.messages.find(params[:id])
    participation = ThreadParticipation.find_or_create_by!(user: current_user, root_message: @root_message)
    
    # Get the previous unread count before updating it
    previous_unread_count = participation.unread_count
    
    # Update thread participation
    participation.update!(unread_count: 0, last_read_at: Time.current)

    # Decrement channel unread count by the number of unread messages in this thread
    # (but ensure it doesn't go below 0)
    if previous_unread_count > 0
      channel_membership = current_user.channel_memberships.find_by(channel: @channel)
      if channel_membership
        new_channel_unread_count = [channel_membership.unread_count - previous_unread_count, 0].max
        channel_membership.update!(unread_count: new_channel_unread_count)
      end
    end

    # Send updated thread unread count to the client so the badge disappears
    NotificationBroadcaster.deliver(user: current_user, payload: {
      type: "thread_unread_counts",
      root_message_id: @root_message.id,
      unread_count: 0,
      channel_id: @channel.id
    })

    # Send updated channel and organization unread counts to update badges
    NotificationBroadcaster.deliver(user: current_user, payload: {
      type: "unread_counts",
      counts: current_user.unread_counts_for_channels,
      organization_counts: current_user.unread_counts_for_organizations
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

    # NOTE: This action is deprecated. Use /api/v1/channels/:channel_id/messages/:id/thread/mute instead.
    render json: { success: true, muted: participation.muted }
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
      # NOTE: This action is deprecated. Use /api/v1/channels/:channel_id/messages/:id instead.
      render json: { success: true, message: @message }
    else
      errors = result.errors || [ result.error ].compact
      errors = [ "Message could not be updated." ] if errors.empty?
      status = result.error == "You can only edit your own messages." ? :forbidden : :unprocessable_entity
      render_error(errors: errors, status: status)
    end
  end

  # REMOVED: edit_form action - Use /api/v1/channels/:channel_id/messages/:id (PATCH) instead
  # REMOVED: edit_history action - Use /api/v1/channels/:channel_id/messages/:id/edit_history instead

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

      # NOTE: This action is deprecated. Use /api/v1/channels/:channel_id/messages/:id instead.
      render json: { success: true, message: @message }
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

  def message_json(message)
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
      reactions: reactions_json(message)
    }
  end

  def reactions_json(message)
    message.reactions_grouped_by_emoji.map do |reaction_data|
      {
        emoji: reaction_data[:emoji],
        users: reaction_data[:users].map { |user| { id: user.id, name: user.name } }
      }
    end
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
