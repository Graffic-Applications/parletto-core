module Api
  module V1
    # "Send later" from the composer (PCORE-219), private to the author. A
    # member of a channel or DM in the current organization schedules a
    # message there; SendScheduledMessagesJob posts it at send_at. The list is
    # the user's pending ones in one channel, soonest first. Only the author
    # sees, edits, sends now or cancels them; anyone else gets a 404. A bot
    # (PCORE-365) does the same in channels it is in, send now included
    # (PCORE-387).
    class ScheduledMessagesController < BaseController
      LIST_LIMIT = 100

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel, only: [ :index, :create ]
      before_action :require_channel_membership, only: [ :index, :create ]
      before_action :set_scheduled_message, only: [ :update, :destroy, :send_now ]

      # GET /channels/:channel_id/scheduled_messages
      def index
        scheduled = current_user.scheduled_messages.pending.where(channel: @channel)
          .soonest_first.limit(LIST_LIMIT).includes(:channel)
        render json: { success: true, scheduled_messages: scheduled.map(&:as_client_json) }
      end

      # POST /channels/:channel_id/scheduled_messages with { content, send_at }
      def create
        return render_archived if @channel.archived_at.present?
        return render_only_owners_can_post unless @channel.postable_by?(current_user)

        scheduled = current_user.scheduled_messages.create!(
          channel: @channel, content: params[:content].to_s, send_at: parse_time(params[:send_at])
        )
        schedule(scheduled)
        render json: { success: true, scheduled_message: scheduled.as_client_json }, status: :created
      end

      # PATCH /scheduled_messages/:id with { content, send_at }, either or both
      def update
        @scheduled.content = params[:content].to_s if params.key?(:content)
        @scheduled.send_at = parse_time(params[:send_at]) if params.key?(:send_at)
        rescheduled = @scheduled.send_at_changed?
        @scheduled.save!
        schedule(@scheduled) if rescheduled
        render json: { success: true, scheduled_message: @scheduled.as_client_json }
      end

      # DELETE /scheduled_messages/:id cancels it
      def destroy
        @scheduled.cancel!
        render json: { success: true }
      end

      # POST /scheduled_messages/:id/send_now posts it the way its job would
      def send_now
        return render_only_owners_can_post unless @scheduled.channel.postable_by?(current_user)

        @scheduled.update_columns(send_at: Time.current, updated_at: Time.current)
        SendScheduledMessagesJob.perform_now(@scheduled)
        @scheduled.reload

        if @scheduled.message_id
          render json: { success: true, message_id: @scheduled.message_id }
        else
          render json: { errors: [ "The message could not be sent." ] }, status: :unprocessable_entity
        end
      end

      private

      # Pending, in a channel the user is still in, in this organization
      def set_scheduled_message
        @scheduled = current_user.scheduled_messages.pending
          .where(channel_id: current_organization.channels.not_deleted
            .where(id: current_user.channel_memberships.select(:channel_id)).select(:id))
          .find(params[:id])
      end

      def schedule(scheduled)
        SendScheduledMessagesJob.set(wait_until: scheduled.send_at).perform_later(scheduled)
      end

      def render_archived
        render json: { errors: [ "This channel is archived." ] }, status: :unprocessable_entity
      end

      # Announcement channels (PCORE-248)
      def render_only_owners_can_post
        render json: { errors: [ Channel::ONLY_OWNERS_CAN_POST_ERROR ] }, status: :forbidden
      end

      def parse_time(value)
        Time.iso8601(value.to_s)
      rescue ArgumentError
        nil
      end
    end
  end
end
