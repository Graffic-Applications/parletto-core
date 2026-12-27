module Api
  module V1
    # "Send later" from the composer, private to the author. A
    # member of a channel or DM in the current organization schedules a
    # message there; SendScheduledMessagesJob posts it at send_at. With a
    # thread_root_id it is a reply in that thread, also sent to the channel
    # with also_in_channel (PCORE-804). The list is the user's pending ones
    # in one channel, or with thread_root_id in one thread, soonest first;
    # without a channel, in every channel of the current organization they
    # are still in (the Drafts page's Scheduled tab, PCORE-810). Only the author
    # sees, edits, sends now or cancels them; anyone else gets a 404. A bot
    # does the same in channels it is in, send now included.
    class ScheduledMessagesController < BaseController
      include ChannelSummaries

      LIST_LIMIT = 100

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel, only: [ :index, :create ], if: :in_channel?
      before_action :require_channel_membership, only: [ :index, :create ], if: :in_channel?
      before_action :set_thread_root, only: [ :index, :create ], if: :in_channel?
      before_action :set_scheduled_message, only: [ :update, :destroy, :send_now ]

      # GET /channels/:channel_id/scheduled_messages, with thread_root_id
      # for a thread's; GET /scheduled_messages for the organization's, each
      # with its channel's name
      def index
        return index_organization unless in_channel?

        scheduled = current_user.scheduled_messages.pending.where(channel: @channel, thread_root: @thread_root)
          .soonest_first.limit(LIST_LIMIT).includes(:channel)
        render json: { success: true, scheduled_messages: scheduled.map(&:as_client_json) }
      end

      # POST /channels/:channel_id/scheduled_messages with { content, send_at },
      # and { thread_root_id, also_in_channel } for a reply
      def create
        return render_archived if @channel.archived_at.present?

        scheduled = current_user.scheduled_messages.new(
          channel: @channel, content: params[:content].to_s, send_at: parse_time(params[:send_at]),
          thread_root: @thread_root,
          also_in_channel: @thread_root.present? && ActiveModel::Type::Boolean.new.cast(params[:also_in_channel]) || false
        )
        return render_only_owners_can_post if scheduled.in_channel_timeline? && !@channel.postable_by?(current_user)

        scheduled.save!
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
        if @scheduled.in_channel_timeline? && !@scheduled.channel.postable_by?(current_user)
          return render_only_owners_can_post
        end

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

      def in_channel?
        params[:channel_id].present?
      end

      def index_organization
        scheduled = visible_pending.soonest_first.limit(LIST_LIMIT).includes(:channel).to_a
        preload_summary_members(scheduled.map(&:channel))
        render json: {
          success: true,
          scheduled_messages: scheduled.map { |item| item.as_client_json.merge(channel: channel_summary(item.channel)) }
        }
      end

      # Pending, in a channel the user is still in, in this organization
      def visible_pending
        current_user.scheduled_messages.pending
          .where(channel_id: current_organization.channels.not_deleted
            .where(id: current_user.channel_memberships.select(:channel_id)).select(:id))
      end

      def set_scheduled_message
        @scheduled = visible_pending.find(params[:id])
      end

      # A reply's thread: a root in the channel that takes replies, as for
      # a reply sent now. A reply's id stands for its root.
      def set_thread_root
        return if params[:thread_root_id].blank?

        @thread_root = @channel.messages.find(params[:thread_root_id]).thread_root_or_self
        return not_found if @thread_root.deleted?
        return unless @thread_root.system?

        render json: { errors: [ "This message can't be replied to." ] }, status: :unprocessable_entity
      end

      def schedule(scheduled)
        SendScheduledMessagesJob.set(wait_until: scheduled.send_at).perform_later(scheduled)
      end

      def render_archived
        render json: { errors: [ "This channel is archived." ] }, status: :unprocessable_entity
      end

      # Announcement channels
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
