module Api
  module V1
    # One feed per bot: everything new in all the channels the bot
    # is in, top-level messages and thread replies alike, so a bot in several
    # channels polls once instead of once per channel, and hears replies in
    # threads it started. Same cursor contract as after_id on the channel
    # timeline. Bots only.
    #
    # With edits_after it also lists edits to messages at or
    # before after_id, so an agent sees a corrected instruction. Edits have
    # their own cursor, edited_at plus id, because an edited message keeps
    # its old id and after_id can only move forward.
    #
    # With reactions_after it also lists reactions people added
    # to or removed from the bot's own messages, from the ReactionEvent log,
    # on a third cursor: the log's id.
    #
    # With deletions_after it also lists messages at or before
    # after_id deleted since that cursor, deleted_at plus id as for edits, so
    # an agent stops acting on a withdrawn instruction. No content.
    #
    # With reminders_after it also lists the bot's own "remind
    # me" reminders that fired since that cursor, delivered_at plus id as for
    # edits, since a reminder set later can fire sooner.
    #
    # With commands_after it also lists the times members ran the bot's
    # slash commands (CommandInvocation), created_at plus id as for
    # reminders.
    #
    # With clicks_after it also lists members' choices among the buttons
    # under the bot's own messages (ButtonClick), on the click's id as for
    # reactions. A member who changes their choice is a new click.
    #
    # With document_comments_after it also lists comments people wrote on
    # the documents of the bot's channels (DocumentComment), on the
    # comment's id as for reactions: "document.comment.created" for one that
    # opens a thread, "document.comment.replied" for a reply. Never the
    # bot's own.
    #
    # ?limit= sizes each page, clamped as on channel reads.
    #
    # ?wait= long-polls: with nothing new on any cursor the caller passed, the
    # request holds up to that many seconds (at most 25) and answers as soon
    # as something arrives. It re-checks with cheap exists? queries, 0.25 s
    # apart at first and then 0.5 s, rather than subscribing to Solid Cable,
    # and holds a Puma thread meanwhile.
    class BotEventsController < BaseController
      include ApplicationConstants
      include ChannelSummaries

      MAX_WAIT = 25
      FIRST_PAUSE = 0.25
      MAX_PAUSE = 0.5

      before_action :require_login
      before_action :require_bot

      def self.monotonic_now
        Process.clock_gettime(Process::CLOCK_MONOTONIC)
      end

      def self.pause(seconds)
        sleep seconds
      end

      def index
        if params[:after_id].blank?
          return render json: { success: false, errors: [ "after_id is required" ] }, status: :bad_request
        end

        edits_cursor = parse_edits_cursor(params[:edits_after]) if params[:edits_after].present?
        if params[:edits_after].present? && edits_cursor.nil?
          return render json: { success: false, errors: [ "edits_after is invalid" ] }, status: :bad_request
        end
        deletions_cursor = parse_edits_cursor(params[:deletions_after]) if params[:deletions_after].present?
        if params[:deletions_after].present? && deletions_cursor.nil?
          return render json: { success: false, errors: [ "deletions_after is invalid" ] }, status: :bad_request
        end
        if params[:reactions_after].present? && !params[:reactions_after].to_s.match?(/\A\d+\z/)
          return render json: { success: false, errors: [ "reactions_after is invalid" ] }, status: :bad_request
        end
        reminders_cursor = parse_edits_cursor(params[:reminders_after]) if params[:reminders_after].present?
        if params[:reminders_after].present? && reminders_cursor.nil?
          return render json: { success: false, errors: [ "reminders_after is invalid" ] }, status: :bad_request
        end
        commands_cursor = parse_edits_cursor(params[:commands_after]) if params[:commands_after].present?
        if params[:commands_after].present? && commands_cursor.nil?
          return render json: { success: false, errors: [ "commands_after is invalid" ] }, status: :bad_request
        end

        if params[:clicks_after].present? && !params[:clicks_after].to_s.match?(/\A\d+\z/)
          return render json: { success: false, errors: [ "clicks_after is invalid" ] }, status: :bad_request
        end
        if params[:document_comments_after].present? && !params[:document_comments_after].to_s.match?(/\A\d+\z/)
          return render json: { success: false, errors: [ "document_comments_after is invalid" ] }, status: :bad_request
        end

        after_id = params[:after_id].to_i
        wait_for_events(after_id, edits_cursor, deletions_cursor, reminders_cursor, commands_cursor)

        # Before the reads, so an edit they miss is after the next cursor
        now = Time.current
        page =events_scope.where("messages.id > ?", after_id)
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
        deletions = []
        more_deletions = false
        if deletions_cursor
          deletion_page = deletions_scope(after_id, *deletions_cursor).to_a
          more_deletions = deletion_page.length > page_size
          deletions = deletion_page.first(page_size)
        end
        reactions = []
        more_reactions = false
        if params[:reactions_after].present?
          reaction_page = reactions_scope(params[:reactions_after].to_i).to_a
          more_reactions = reaction_page.length > page_size
          reactions = reaction_page.first(page_size)
        end
        reminders = []
        more_reminders = false
        if reminders_cursor
          reminder_page = reminders_scope(*reminders_cursor).to_a
          more_reminders = reminder_page.length > page_size
          reminders = reminder_page.first(page_size)
        end
        commands = []
        more_commands = false
        if commands_cursor
          command_page = commands_scope(*commands_cursor).to_a
          more_commands = command_page.length > page_size
          commands = command_page.first(page_size)
        end
        clicks = []
        more_clicks = false
        if params[:clicks_after].present?
          click_page = clicks_scope(params[:clicks_after].to_i).to_a
          more_clicks = click_page.length > page_size
          clicks = click_page.first(page_size)
        end
        document_comments = []
        more_document_comments = false
        if params[:document_comments_after].present?
          comment_page = document_comments_scope(params[:document_comments_after].to_i).to_a
          more_document_comments = comment_page.length > page_size
          document_comments = comment_page.first(page_size)
        end
        first_comment_ids = DocumentCommentEventPresenter.first_comment_ids_for(document_comments)
        # Reply counts for the page's roots in one query
        thread_summaries = Message.thread_summaries(events + edits)
        forward_options = forwarded_card_options(events + edits)
        Message.preload_button_clicks(events + edits)

        count = events.size + edits.size + deletions.size + reactions.size + reminders.size + commands.size + clicks.size +
          document_comments.size
        log_poll(count) if count.positive?

        render json: {
          success: true,
          events: events.map { |m| present_event(m, "new", thread_summaries, forward_options) } +
            edits.map { |m| present_event(m, "edited", thread_summaries, forward_options) } +
            deletions.map { |m| present_deletion(m) } +
            reactions.map { |r| present_reaction(r) } +
            reminders.map { |r| present_reminder(r) } +
            commands.map { |c| present_command(c) } +
            clicks.map { |c| present_click(c) } +
            document_comments.map { |c| DocumentCommentEventPresenter.present(c, base_url: request.base_url, first_comment_ids: first_comment_ids) },
          has_more: has_more || more_edits || more_deletions || more_reactions || more_reminders || more_commands || more_clicks ||
            more_document_comments,
          newest_id: events.last&.id,
          # The last edit while more are waiting, else now: every edit up to
          # now came back, and a message this page returns as new already
          # has its edited content, so it won't come back as an edit too.
          # Without edits_after it also starts at now: no backlog of old edits.
          edits_cursor: format_edits_cursor(*(more_edits ? [ edits.last.edited_at, edits.last.id ] : [ now, 0 ])),
          # Likewise. A message deleted after now, which this page may have
          # left out, comes back once as deleted on a later poll.
          deletions_cursor: format_edits_cursor(*(more_deletions ? [ deletions.last.deleted_at, deletions.last.id ] : [ now, 0 ])),
          # The last reaction returned, else the caller's cursor. A first poll
          # without reactions_after starts at the newest in the log, so there
          # is no backlog. Ids only grow, so nothing logged later is skipped.
          reactions_cursor: reactions.last&.id || newest_reaction_id(params[:reactions_after]),
          # As for edits: the last reminder while more are waiting, else now
          reminders_cursor: format_edits_cursor(*(more_reminders ? [ reminders.last.delivered_at, reminders.last.id ] : [ now, 0 ])),
          # And for commands
          commands_cursor: format_edits_cursor(*(more_commands ? [ commands.last.created_at, commands.last.id ] : [ now, 0 ])),
          # As for reactions: the last click returned, else the caller's
          # cursor, else the newest click on the bot's messages
          clicks_cursor: clicks.last&.id || newest_click_id(params[:clicks_after]),
          # And for comments on documents
          document_comments_cursor: document_comments.last&.id || newest_document_comment_id(params[:document_comments_after])
        }
      end

      private

      # Whole seconds, 0 to MAX_WAIT; anything else is 0
      def wait_seconds
        value = params[:wait].to_s
        value.match?(/\A\d+\z/) ? value.to_i.clamp(0, MAX_WAIT) : 0
      end

      # Returns once anything is waiting on a cursor the caller passed, or
      # when wait runs out. The full read follows either way.
      def wait_for_events(after_id, edits_cursor, deletions_cursor, reminders_cursor, commands_cursor)
        wait = wait_seconds
        return if wait.zero?

        deadline = self.class.monotonic_now + wait
        pause = FIRST_PAUSE
        # Uncached, or the request's query cache answers every re-check
        until ActiveRecord::Base.uncached { anything_new?(after_id, edits_cursor, deletions_cursor, reminders_cursor, commands_cursor) }
          remaining = deadline - self.class.monotonic_now
          break if remaining <= 0

          self.class.pause([ pause, remaining ].min)
          pause = [ pause * 2, MAX_PAUSE ].min
        end
      end

      def anything_new?(after_id, edits_cursor, deletions_cursor, reminders_cursor, commands_cursor)
        feed_messages.where("messages.id > ?", after_id).exists? ||
          (edits_cursor && edits_scope(after_id, *edits_cursor).exists?) ||
          (deletions_cursor && deletions_scope(after_id, *deletions_cursor).exists?) ||
          (params[:reactions_after].present? && reactions_scope(params[:reactions_after].to_i).exists?) ||
          (reminders_cursor && reminders_scope(*reminders_cursor).exists?) ||
          (commands_cursor && commands_scope(*commands_cursor).exists?) ||
          (params[:clicks_after].present? && clicks_scope(params[:clicks_after].to_i).exists?) ||
          (params[:document_comments_after].present? &&
            document_comments_scope(params[:document_comments_after].to_i).exists?) ||
          false
      end

      # QuietBotEventsPoll silenced this request's own log lines, so a poll
      # that found something says so in one line
      def log_poll(count)
        return unless request.env[QuietBotEventsPoll::ENV_KEY]

        Rails.logger.log_at(Logger::INFO) do
          Rails.logger.info "Bot events: #{count} #{"event".pluralize(count)} for bot ##{current_bot.id}"
        end
      end

      def present_event(message, event, thread_summaries, forward_options)
        { event: event, edited_at: message.edited_at&.iso8601(6) }
          .merge(MessagePresenter.present(message, organization: current_organization, thread_summaries: thread_summaries,
            **forward_options))
      end

      # Which message is gone and when, never what it said
      def present_deletion(message)
        {
          event: "deleted",
          id: message.id,
          channel_id: message.channel_id,
          thread_root_id: message.thread_root_id,
          deleted_at: message.deleted_at.iso8601(6)
        }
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

      # Which of the bot's reminders fired, on which message, and when
      def present_reminder(reminder)
        {
          event: "reminder",
          id: reminder.id,
          message_id: reminder.message_id,
          channel_id: reminder.message.channel_id,
          thread_root_id: reminder.message.thread_root_id,
          remind_at: reminder.remind_at.iso8601,
          fired_at: reminder.delivered_at.iso8601(6)
        }
      end

      # Who ran which of the bot's commands, where, and what followed the name
      def present_command(invocation)
        {
          event: "command",
          id: invocation.id,
          name: invocation.name,
          text: invocation.text,
          channel_id: invocation.channel_id,
          user: { id: invocation.user.id, name: invocation.user.name },
          invoked_at: invocation.created_at.iso8601(6)
        }
      end

      # Who clicked which button under which of the bot's messages, and when
      def present_click(click)
        {
          event: "button_click",
          id: click.id,
          message_id: click.message_id,
          button_id: click.button_id,
          channel_id: click.message.channel_id,
          thread_root_id: click.message.thread_root_id,
          user: { id: click.user.id, name: click.user.name },
          clicked_at: click.clicked_at.iso8601(6)
        }
      end

      # Members' choices among the buttons of the bot's own messages, in the
      # channels it can read now, oldest first. A replaced choice is gone,
      # so a member who changes their mind between polls is one event.
      def clicks_scope(after)
        ButtonClick.where("button_clicks.id > ?", after)
          .where(message_id: bot_messages_scope.select(:id))
          .includes(:user, :message)
          .order(id: :asc).limit(page_size + 1)
      end

      def newest_click_id(after)
        return after.to_i if after.present?

        ButtonClick.where(message_id: bot_messages_scope.select(:id)).maximum(:id).to_i
      end

      # Comments others wrote on the documents of the channels the bot can
      # read now, oldest first. Each is one event, so a thread opened and
      # replied to between polls is two.
      def document_comments_scope(after)
        document_comments_feed.where("document_comments.id > ?", after)
          # A comment whose author is gone (nil) still counts
          .where("document_comments.author_id IS NULL OR document_comments.author_id <> ?", current_bot.user_id)
          .includes(:author, thread: :channel_document)
          .order(id: :asc).limit(page_size + 1)
      end

      def newest_document_comment_id(after)
        return after.to_i if after.present?

        document_comments_feed.maximum(:id).to_i
      end

      def document_comments_feed
        DocumentComment.joins(thread: :channel_document)
          .where(channel_documents: { channel_id: visible_channel_ids })
      end

      # Times members ran the bot's commands after the cursor, in channels it
      # is still in, oldest first. Each comes back once.
      def commands_scope(created_at, id)
        current_bot.command_invocations
          .where("command_invocations.created_at > :at OR (command_invocations.created_at = :at AND command_invocations.id > :id)",
            at: created_at, id: id)
          .where(channel_id: visible_channel_ids)
          .includes(:user)
          .order(created_at: :asc, id: :asc).limit(page_size + 1)
      end

      # The bot's reminders that fired after the cursor, on messages it can
      # still read, oldest first. Each fires once, so each comes back once.
      def reminders_scope(delivered_at, id)
        current_bot.user.message_reminders
          .where("message_reminders.delivered_at > :at OR (message_reminders.delivered_at = :at AND message_reminders.id > :id)",
            at: delivered_at, id: id)
          .joins(:message).merge(Message.not_deleted)
          .where(messages: { channel_id: visible_channel_ids })
          .includes(:message)
          .order(delivered_at: :asc, id: :asc).limit(page_size + 1)
      end

      # Reactions other users added to or removed from the bot's own messages,
      # in the channels it can read now, oldest first. Each change is its own
      # event, so adding and removing between polls is two.
      def reactions_scope(after)
        ReactionEvent.where("reaction_events.id > ?", after)
          .where.not(user_id: current_bot.user_id)
          .where(message_id: bot_messages_scope.select(:id))
          .includes(:user, :message)
          .order(id: :asc).limit(page_size + 1)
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
          .order(edited_at: :asc, id: :asc).limit(page_size + 1)
      end

      # Messages the bot could already have seen, deleted after the cursor, in
      # the same channels as edits and never its own. Deleted only once, so
      # each comes back once.
      def deletions_scope(after_id, deleted_at, id)
        Message.where(channel_id: visible_channel_ids)
          .where.not(user_id: current_bot.user_id)
          .where("messages.id <= ?", after_id)
          .where("messages.deleted_at > :at OR (messages.deleted_at = :at AND messages.id > :id)", at: deleted_at, id: id)
          .order(deleted_at: :asc, id: :asc).limit(page_size + 1)
      end

      # "2026-11-04T10:00:00.123456Z_42": edited_at (or deleted_at) to the microsecond, then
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
      # removed from drops out at once. Its own DMs count, other
      # DMs and deleted channels never do.
      def events_scope
        feed_messages
          .with_rich_text_content
          .includes(:mentions, link_preview: { thumbnail_attachment: :blob }, user: { photo_attachment: :blob }, reactions: :user, poll: [ :options, :votes ],
            forwarded_message: [ :user, :channel ], rich_text_content: { embeds_attachments: :blob })
      end

      # Without the preloads, for the long-poll's exists? checks
      def feed_messages
        Message.not_deleted
          .where(channel_id: visible_channel_ids)
          .where.not(user_id: current_bot.user_id)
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
