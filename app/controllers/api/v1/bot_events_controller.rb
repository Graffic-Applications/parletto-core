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
    # With reactions_after (PCORE-338) it also lists reactions people added
    # to or removed from the bot's own messages, from the ReactionEvent log,
    # on a third cursor: the log's id.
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
        if params[:reactions_after].present? && !params[:reactions_after].to_s.match?(/\A\d+\z/)
          return render json: { success: false, errors: [ "reactions_after is invalid" ] }, status: :bad_request
        end

        # Before the reads, so an edit they miss is after the next cursor
        now = Time.current
        after_id = params[:after_id].to_i
        page = events_scope.where("messages.id > ?", after_id)
          .order(id: :asc).limit(MESSAGE_PAGE_SIZE_WITH_EXTRA).to_a
        has_more = page.length > MESSAGE_PAGE_SIZE
        events = page.first(MESSAGE_PAGE_SIZE)

        edits = []
        more_edits = false
        if edits_cursor
          edit_page = edits_scope(after_id, *edits_cursor).to_a
          more_edits = edit_page.length > MESSAGE_PAGE_SIZE
          edits = edit_page.first(MESSAGE_PAGE_SIZE)
        end
        reactions = []
        more_reactions = false
        if params[:reactions_after].present?
          reaction_page = reactions_scope(params[:reactions_after].to_i).to_a
          more_reactions = reaction_page.length > MESSAGE_PAGE_SIZE
          reactions = reaction_page.first(MESSAGE_PAGE_SIZE)
        end
        # Reply counts for the page's roots in one query (PCORE-329)
        thread_summaries = Message.thread_summaries(events + edits)

        render json: {
          success: true,
          events: events.map { |m| present_event(m, "new", thread_summaries) } +
            edits.map { |m| present_event(m, "edited", thread_summaries) } +
            reactions.map { |r| present_reaction(r) },
          has_more: has_more || more_edits || more_reactions,
          newest_id: events.last&.id,
          # The last edit while more are waiting, else now: every edit up to
          # now came back, and a message this page returns as new already
          # has its edited content, so it won't come back as an edit too.
          # Without edits_after it also starts at now: no backlog of old edits.
          edits_cursor: format_edits_cursor(*(more_edits ? [ edits.last.edited_at, edits.last.id ] : [ now, 0 ])),
          # The last reaction returned, else the caller's cursor. A first poll
          # without reactions_after starts at the newest in the log, so there
          # is no backlog. Ids only grow, so nothing logged later is skipped.
          reactions_cursor: reactions.last&.id || newest_reaction_id(params[:reactions_after])
        }
      end

      private

      def present_event(message, event, thread_summaries)
        { event: event, edited_at: message.edited_at&.iso8601(6) }
          .merge(MessagePresenter.present(message, organization: current_organization, thread_summaries: thread_summaries))
      end

      def present_reaction(reaction_event)
        {
          event: "reaction",
          id: reaction_event.id,
          action: reaction_event.action,
          emoji: reaction_event.emoji,
          message_id: reaction_event.message_id,
          channel_id: reaction_event.message.channel_id,
          thread_root_id: reaction_event.message.thread_root_id,
          user: { id: reaction_event.user.id, name: reaction_event.user.name },
          reacted_at: reaction_event.created_at.iso8601(6)
        }
      end

      # Reactions other users added to or removed from the bot's own messages,
      # in the channels it can read now, oldest first. Each change is its own
      # event, so adding and removing between polls is two.
      def reactions_scope(after)
        ReactionEvent.where("reaction_events.id > ?", after)
          .where.not(user_id: current_bot.user_id)
          .where(message_id: bot_messages_scope.select(:id))
          .includes(:user, :message)
          .order(id: :asc).limit(MESSAGE_PAGE_SIZE_WITH_EXTRA)
      end

      def newest_reaction_id(after)
        return after.to_i if after.present?

        ReactionEvent.where(message_id: bot_messages_scope.select(:id)).maximum(:id).to_i
      end

      # Messages the bot could already have seen (id up to after_id), edited
      # after the cursor. Each comes back once per poll that follows its edit,
      # with its current content; two edits between polls are one event.
      def edits_scope(after_id, edited_at, id)
        events_scope.where("messages.id <= ?", after_id)
          .where("messages.edited_at > :at OR (messages.edited_at = :at AND messages.id > :id)", at: edited_at, id: id)
          .order(edited_at: :asc, id: :asc).limit(MESSAGE_PAGE_SIZE_WITH_EXTRA)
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
        Message.not_deleted
          .where(channel_id: visible_channel_ids)
          .where.not(user_id: current_bot.user_id)
          .with_rich_text_content
          .includes(:link_preview, :mentions, user: { photo_attachment: :blob }, reactions: :user, poll: [ :options, :votes ],
            forwarded_message: [ :user, { channel: :users } ])
      end

      # The bot's own messages, in the same channels
      def bot_messages_scope
        Message.not_deleted.where(channel_id: visible_channel_ids, user_id: current_bot.user_id)
      end

      def visible_channel_ids
        current_bot.user.channel_memberships
          .joins(:channel)
          .merge(current_organization.channels.not_deleted)
          .select(:channel_id)
      end
    end
  end
end
