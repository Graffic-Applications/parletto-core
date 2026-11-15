module Api
  module V1
    # The All unreads page: every channel and DM of the current
    # organization the user has unread in, starred first, then newest
    # message first, each with its unread messages after the user's read
    # point. Muted channels have no badge, so they are left out. Two queries
    # for the messages whatever the number of groups.
    #
    # The one rule: a group lists what its badge,
    # ChannelMembership#unread_count, counts. That is messages from others
    # after the channel's read point that are either in the channel's
    # timeline (roots, and replies also sent to the channel;
    # UnreadTracker) or thread-only replies the user is a participant of:
    # they wrote the root or an earlier reply, or the reply mentions them,
    # and they haven't muted or since read the thread (ThreadReplyService
    # bumps the badge for those, and opening the thread takes them off
    # again). Opening the channel clears both, so both are listed here, a
    # thread reply linking to its thread. Deleting a message takes it off the
    # badge (UnreadRetraction); a channel whose badge still counts
    # something no longer listable keeps its group, with no messages, so the
    # page never comes up empty under a badge.
    class UnreadsController < BaseController
      include ChannelSummaries

      GROUP_MESSAGE_LIMIT = 20
      EXCERPT_LENGTH = 500

      # A thread-only reply on the user's badge (ThreadReplyService): they
      # have an unmuted participation not read since, and wrote the root or
      # an earlier reply (ThreadParticipants.author_ids), or are mentioned.
      # Bound to the current user through the joined channel_memberships row.
      THREAD_REPLY_COUNTED = <<~SQL.squish
        (messages.thread_root_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM thread_participations
          WHERE thread_participations.root_message_id = messages.thread_root_id
            AND thread_participations.user_id = channel_memberships.user_id
            AND thread_participations.muted = FALSE
            AND (thread_participations.last_read_at IS NULL OR messages.created_at > thread_participations.last_read_at)
        ) AND (
          EXISTS (
            SELECT 1 FROM messages AS earlier
            WHERE earlier.user_id = channel_memberships.user_id
              AND (earlier.app_name IS NULL OR earlier.app_name = '')
              AND (earlier.id = messages.thread_root_id
                OR (earlier.thread_root_id = messages.thread_root_id AND earlier.id < messages.id AND earlier.deleted_at IS NULL))
          ) OR EXISTS (
            SELECT 1 FROM mentions
            WHERE mentions.message_id = messages.id AND mentions.user_id = channel_memberships.user_id
          )
        ))
      SQL

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      def index
        memberships = unread_memberships.to_a
        preload_summary_members(memberships.map(&:channel))
        messages = unread_messages(memberships).group_by(&:channel_id)

        groups = memberships.filter_map do |membership|
          channel_messages = messages.fetch(membership.channel_id, [])
          total = channel_messages.first&.read_attribute(:unread_total).to_i
          channel_summary(membership.channel).merge(
            starred: membership.starred_at.present?,
            unread_count: membership.unread_count,
            more_count: total - channel_messages.size,
            messages: channel_messages.map { |message| message_json(message) }
          )
        end

        render json: { groups: groups }
      end

      private

      def unread_memberships
        current_user.channel_memberships
          .joins(:channel)
          .merge(current_organization.channels.active)
          .unmuted
          .where("channel_memberships.unread_count > 0")
          .includes(:channel)
          .order(Arel.sql("CASE WHEN channel_memberships.starred_at IS NULL THEN 1 ELSE 0 END"))
          .order(Arel.sql("channels.last_message_at DESC NULLS LAST"), "channels.id")
      end

      # The first GROUP_MESSAGE_LIMIT unread messages of each channel, oldest
      # first, each carrying its channel's unread total
      def unread_messages(memberships)
        return [] if memberships.empty?

        ranked = Message.not_deleted
          .where(after_read_points(memberships))
          .where("messages.thread_root_id IS NULL OR messages.also_in_channel = TRUE OR #{THREAD_REPLY_COUNTED}")
          .joins("INNER JOIN channel_memberships ON channel_memberships.channel_id = messages.channel_id")
          .where(channel_memberships: { user_id: current_user.id })
          .where("channel_memberships.last_read_at IS NULL OR messages.created_at > channel_memberships.last_read_at")
          # Their own messages never count, but a webhook's posts do (UnreadTracker)
          .where("messages.user_id <> :id OR messages.app_name IS NOT NULL", id: current_user.id)
          .select(
            "messages.*",
            "ROW_NUMBER() OVER (PARTITION BY messages.channel_id ORDER BY messages.created_at, messages.id) AS unread_rank",
            "COUNT(*) OVER (PARTITION BY messages.channel_id) AS unread_total"
          )

        Message.from(ranked, :messages)
          .where("messages.unread_rank <= ?", GROUP_MESSAGE_LIMIT)
          .order("messages.created_at", "messages.id")
          .includes(:user)
          .to_a
      end

      # Each channel's messages after its read point, as ranges of
      # index_messages_on_channel_id_and_created_at_and_id. The join below
      # compares the same read points, but from a joined row neither database
      # can use the index, so they read every message of the channels
      # (PCORE-452).
      def after_read_points(memberships)
        memberships.map do |membership|
          if membership.last_read_at
            Message.sanitize_sql([ "(messages.channel_id = ? AND messages.created_at > ?)", membership.channel_id, membership.last_read_at ])
          else
            Message.sanitize_sql([ "messages.channel_id = ?", membership.channel_id ])
          end
        end.join(" OR ")
      end

      def message_json(message)
        {
          id: message.id,
          # Set for a reply; its link opens the thread
          thread_root_id: message.thread_root_id,
          # A reply only in its thread, not in the channel's timeline
          in_thread_only: message.thread_root_id.present? && !message.also_in_channel?,
          excerpt: message.plain_text.to_s.squish.truncate(EXCERPT_LENGTH),
          created_at: message.created_at.iso8601,
          user: message.author_summary
        }
      end
    end
  end
end
