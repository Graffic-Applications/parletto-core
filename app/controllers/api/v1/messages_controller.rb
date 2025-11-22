module Api
  module V1
    class MessagesController < BaseController
      include ApplicationConstants
      include MessagesHelper

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel

      def index
        base_scope = @channel.messages
          .where(thread_root_id: nil)
          .includes(user: { photo_attachment: :blob }, reactions: :user)
          .order(created_at: :desc, id: :desc)

        if params[:before_id].present?
          base_scope = base_scope.where("id < ?", params[:before_id])
        end

        page = base_scope.limit(MESSAGE_PAGE_SIZE_WITH_EXTRA).to_a
        has_more = page.length > MESSAGE_PAGE_SIZE
        page = page.first(MESSAGE_PAGE_SIZE)
        messages = page.reverse

        oldest_id = messages.first&.id

        render json: {
          success: true,
          messages: messages.map { |m| message_json(m) },
          has_more: has_more,
          oldest_id: oldest_id
        }
      end

      def create
        message = MessageCreationService.create(
          params: message_params,
          user: current_user,
          channel: @channel,
          organization: current_organization
        )

        if message.persisted?
          render json: {
            success: true,
            message: message_json(message),
            redirect_url: params[:redirect_url]
          }
        else
          errors = message.errors.full_messages
          errors = [ "Message could not be created." ] if errors.empty?
          status = errors.any? { |e| e.include?("access") } ? :forbidden : :unprocessable_entity
          render json: { errors: errors }, status: status
        end
      end

      def update
        message = @channel.messages.find(params[:id])

        result = MessageEditService.update(
          message: message,
          params: message_params,
          user: current_user,
          organization: current_organization
        )

        if result.success
          render json: { success: true, message: message_json(result.message) }
        else
          errors = result.errors || [ result.error ].compact
          errors = [ "Message could not be updated." ] if errors.empty?
          status = result.error == "You can only edit your own messages." ? :forbidden : :unprocessable_entity
          render json: { errors: errors }, status: status
        end
      end

      def destroy
        message = @channel.messages.find(params[:id])

        result = MessageDeletionService.delete(
          message: message,
          user: current_user,
          organization: current_organization
        )

        if result.success
          # Reload message to get updated deleted_at
          message.reload
          render json: { success: true, message: message_json(message) }
        else
          errors = result.errors || [ result.error ].compact
          errors = [ "Message could not be deleted." ] if errors.empty?
          status = result.error == "You can only delete your own messages." ? :forbidden : :unprocessable_entity
          render json: { errors: errors }, status: status
        end
      end

      def show
        message = @channel.messages.find(params[:id])
        message_organization = @channel.organization

        # Verify user has access to this channel
        unless current_user.channel_memberships.exists?(channel: @channel)
          return render json: { errors: [ "You don't have access to this channel." ] }, status: :forbidden
        end

        # Allow message owner OR organization owner to view deleted message content
        unless message.user_id == current_user.id || current_user.owner_of?(message_organization)
          return render json: { errors: [ "Only message owners and organization owners can view deleted message content." ] }, status: :forbidden
        end

        render json: {
          success: true,
          message: {
            id: message.id,
            content: highlight_mentions(message.get_html_content, organization: message_organization),
            user: {
              name: message.user.name
            },
            created_at: message.created_at.iso8601
          }
        }
      end

      def reactions
        message = @channel.messages.find(params[:id])

        # Verify user has access to this channel
        unless current_user.channel_memberships.exists?(channel: @channel)
          return render json: { errors: [ "You don't have access to this channel." ] }, status: :forbidden
        end

        emoji = params[:emoji]
        if emoji.blank?
          return render json: { errors: [ "Emoji is required" ] }, status: :unprocessable_entity
        end

        # Toggle reaction: create if doesn't exist, delete if exists
        reaction = message.reactions.find_by(user: current_user, emoji: emoji)

        if reaction
          reaction.destroy
          action = "removed"
        else
          reaction = message.reactions.create!(user: current_user, emoji: emoji)
          action = "added"
        end

        # Broadcast reaction changes
        broadcast_reaction_changes(message)

        # Reload message to get fresh reactions
        message.reload

        render json: {
          success: true,
          action: action,
          message: message_json(message)
        }
      end

      def destroy_reaction
        message = @channel.messages.find(params[:id])

        # Verify user has access to this channel
        unless current_user.channel_memberships.exists?(channel: @channel)
          return render json: { errors: [ "You don't have access to this channel." ] }, status: :forbidden
        end

        emoji = params[:emoji]
        reaction = message.reactions.find_by(user: current_user, emoji: emoji)

        if reaction
          reaction.destroy
          broadcast_reaction_changes(message)

          # Reload message to get fresh reactions
          message.reload

          render json: {
            success: true,
            message: message_json(message)
          }
        else
          render json: { errors: [ "Reaction not found" ] }, status: :not_found
        end
      end

      def toggle_thread_mute
        root_message = @channel.messages.find(params[:id])

        # Ensure it's a root message (thread root)
        unless root_message.thread_root_id.nil?
          root_message = root_message.thread_root_or_self
        end

        # Check if participation already exists
        participation = ThreadParticipation.find_by(user: current_user, root_message: root_message)

        if participation
          # Toggle existing participation
          participation.update!(muted: !participation.muted)
        else
          # Create new participation with notifications ON (muted=false)
          participation = ThreadParticipation.create!(user: current_user, root_message: root_message, muted: false)
        end

        render json: { success: true, muted: participation.muted }
      end

      def thread
        root_message = @channel.messages.find(params[:id])
        unless root_message.thread_root_id.nil?
          root_message = root_message.thread_root_or_self
        end
        replies = root_message.replies.includes(user: { photo_attachment: :blob }, reactions: :user).order(created_at: :asc).limit(THREAD_REPLIES_LIMIT)

        render json: {
          success: true,
          root_message: message_json(root_message),
          replies: replies.map { |m| message_json(m) }
        }
      end

      def replies
        root_message = @channel.messages.find(params[:id])
        unless root_message.thread_root_id.nil?
          root_message = root_message.thread_root_or_self
        end

        message = Message.new(message_params)
        result = ThreadReplyService.create(
          message: message,
          user: current_user,
          channel: @channel,
          root_message: root_message,
          organization: current_organization
        )

        if result.success
          # Get thread participation state for the current user to update UI
          thread_participation = ThreadParticipation.find_by(user: current_user, root_message: root_message)
          is_muted = thread_participation.nil? ? true : thread_participation.muted

          render json: {
            success: true,
            message: message_json(message),
            root_message_id: root_message.id,
            thread_participation: {
              muted: is_muted
            }
          }
        else
          errors = result.errors || [ result.error ].compact
          errors = [ "Reply could not be created." ] if errors.empty?
          status = result.error == "No access" ? :forbidden : :unprocessable_entity
          render json: { errors: errors }, status: status
        end
      end

      def mark_read
        root_message = @channel.messages.find(params[:id])
        unless root_message.thread_root_id.nil?
          root_message = root_message.thread_root_or_self
        end
        participation = ThreadParticipation.find_or_create_by!(user: current_user, root_message: root_message)

        # Get the previous unread count before updating it
        previous_unread_count = participation.unread_count

        # Update thread participation
        participation.update!(unread_count: 0, last_read_at: Time.current)

        # Decrement channel unread count by the number of unread messages in this thread
        # (but ensure it doesn't go below 0)
        if previous_unread_count > 0
          channel_membership = current_user.channel_memberships.find_by(channel: @channel)
          if channel_membership
            new_channel_unread_count = [ channel_membership.unread_count - previous_unread_count, 0 ].max
            channel_membership.update!(unread_count: new_channel_unread_count)
          end
        end

        # Send updated thread unread count to the client so the badge disappears
        NotificationBroadcaster.deliver(user: current_user, payload: {
          type: "thread_unread_counts",
          root_message_id: root_message.id,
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

      def edit_history
        message = @channel.messages.find(params[:id])

        # Verify user has access to this channel
        unless current_user.channel_memberships.exists?(channel: @channel)
          return render json: { errors: [ "You don't have access to this channel." ] }, status: :forbidden
        end

        edits = message.message_edits.ordered

        # Set timezone for rendering
        set_time_zone_for_render

        # Process content using helper (handles attachments and mentions)
        helper = ApplicationController.helpers
        current_content = helper.highlight_mentions(message.content, organization: current_organization)

        # Build edit history data
        edit_history_data = edits.map do |edit|
          {
            content: helper.highlight_mentions(edit.content, organization: current_organization),
            edited_at: edit.edited_at.iso8601
          }
        end

        render json: {
          success: true,
          current_version: {
            content: current_content,
            updated_at: message.updated_at.iso8601
          },
          edits: edit_history_data
        }
      end

      private

      def set_channel
        @channel = current_organization.channels.find(params[:channel_id])
      end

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

      def broadcast_reaction_changes(message)
        # Reload message to get fresh reactions
        message.reload

        # Broadcast to all organization members
        current_organization.users.find_each do |user|
          NotificationBroadcaster.deliver(user: user, payload: {
            type: "reaction_update",
            message_id: message.id,
            channel_id: message.channel.id,
            reactions: reactions_json(message)
          })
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
    end
  end
end
