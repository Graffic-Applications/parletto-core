module Api
  module V1
    # One feed per bot (PCORE-294): everything new in all the channels the bot
    # is in, top-level messages and thread replies alike, so a bot in several
    # channels polls once instead of once per channel, and hears replies in
    # threads it started. Same cursor contract as after_id on the channel
    # timeline (PCORE-270). Bots only.
    class BotEventsController < BaseController
      include ApplicationConstants

      before_action :require_login
      before_action :require_bot

      def index
        if params[:after_id].blank?
          return render json: { success: false, errors: [ "after_id is required" ] }, status: :bad_request
        end

        page = events_scope.where("messages.id > ?", params[:after_id].to_i)
          .order(id: :asc).limit(MESSAGE_PAGE_SIZE_WITH_EXTRA).to_a
        has_more = page.length > MESSAGE_PAGE_SIZE
        events = page.first(MESSAGE_PAGE_SIZE)
        # Reply counts for the page's roots in one query (PCORE-329)
        thread_summaries = Message.thread_summaries(events)

        render json: {
          success: true,
          events: events.map { |m|
            MessagePresenter.present(m, organization: current_organization, thread_summaries: thread_summaries)
          },
          has_more: has_more,
          newest_id: events.last&.id
        }
      end

      private

      def require_bot
        return if current_bot

        render json: { success: false, errors: [ "Only bots can use this endpoint" ] }, status: :forbidden
      end

      # Membership is checked here, on every request, so a channel the bot was
      # removed from drops out at once. Its own DMs count (PCORE-296), other
      # DMs and deleted channels never do.
      def events_scope
        channel_ids = current_bot.user.channel_memberships
          .joins(:channel)
          .merge(current_organization.channels.not_deleted)
          .select(:channel_id)

        Message.not_deleted
          .where(channel_id: channel_ids)
          .where.not(user_id: current_bot.user_id)
          .with_rich_text_content
          .includes(:link_preview, :mentions, user: { photo_attachment: :blob }, reactions: :user, poll: [ :options, :votes ],
            forwarded_message: [ :user, { channel: :users } ])
      end
    end
  end
end
