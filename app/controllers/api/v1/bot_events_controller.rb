module Api
  module V1
    # One feed per bot (PCORE-294): everything new in all the channels the bot
    # is in, top-level messages and thread replies alike, so a bot in several
    # channels polls once instead of once per channel, and hears replies in
    # threads it started. Same cursor contract as after_id on the channel
    # timeline (PCORE-270). Bots only.
    #
    # With edits_after (PCORE-335) it also lists edits to messages at or
    # before after_id, so an agent sees a corrected instruction. Edits have
    # their own cursor, edited_at plus id, because an edited message keeps
    # its old id and after_id can only move forward.
    #
    # ?limit= (PCORE-339) sizes both pages, clamped as on channel reads.
    class BotEventsController < BaseController
      include ApplicationConstants

      before_action :require_login
      before_action :require_bot

      def index
        if params[:after_id].blank?
          return render json: { success: false, errors: [ "after_id is required" ] }, status: :bad_request
        end

        edits_cursor = parse_edits_cursor(params[:edits_after]) if params[:edits_after].present?
        if params[:edits_after].present? && edits_cursor.nil?
          return render json: { success: false, errors: [ "edits_after is invalid" ] }, status: :bad_request
        end

        # Before the reads, so an edit they miss is after the next cursor
        now = Time.current
        after_id = params[:after_id].to_i
        page = events_scope.where("messages.id > ?", after_id)
          .order(id: :asc).limit(page_size + 1).to_a
        has_more = page.length > page_size
        events = page.first(page_size)

        edits = []
        more_edits = false
        if edits_cursor
          edit_page = edits_scope(after_id, *edits_cursor).to_a
          more_edits = edit_page.length > page_size
          edits = edit_page.first(page_size)
        end
        # Reply counts for the page's roots in one query (PCORE-329)
        thread_summaries = Message.thread_summaries(events + edits)

        render json: {
          success: true,
          events: events.map { |m| present_event(m, "new", thread_summaries) } +
            edits.map { |m| present_event(m, "edited", thread_summaries) },
          has_more: has_more || more_edits,
          newest_id: events.last&.id,
          # The last edit while more are waiting, else now: every edit up to
          # now came back, and a message this page returns as new already
          # has its edited content, so it won't come back as an edit too.
          # Without edits_after it also starts at now: no backlog of old edits.
          edits_cursor: format_edits_cursor(*(more_edits ? [ edits.last.edited_at, edits.last.id ] : [ now, 0 ]))
        }
      end

      private

      def present_event(message, event, thread_summaries)
        { event: event, edited_at: message.edited_at&.iso8601(6) }
          .merge(MessagePresenter.present(message, organization: current_organization, thread_summaries: thread_summaries))
      end

      # Messages the bot could already have seen (id up to after_id), edited
      # after the cursor. Each comes back once per poll that follows its edit,
      # with its current content; two edits between polls are one event.
      def edits_scope(after_id, edited_at, id)
        events_scope.where("messages.id <= ?", after_id)
          .where("messages.edited_at > :at OR (messages.edited_at = :at AND messages.id > :id)", at: edited_at, id: id)
          .order(edited_at: :asc, id: :asc).limit(page_size + 1)
      end

      # "2026-11-04T10:00:00.123456Z_42": edited_at to the microsecond, then
      # the message id to order edits made in the same microsecond
      def format_edits_cursor(edited_at, id)
        "#{edited_at.utc.iso8601(6)}_#{id}"
      end

      def parse_edits_cursor(value)
        time, id = value.to_s.split("_", 2)
        return unless id&.match?(/\A\d+\z/)

        [ Time.iso8601(time), id.to_i ]
      rescue ArgumentError
        nil
      end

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
