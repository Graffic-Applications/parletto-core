module Api
  module V1
    # The All unreads page (PCORE-235): every channel and DM of the current
    # organization the user has unread in, starred first, then newest
    # message first, each with its unread messages after the user's read
    # point. Muted channels have no badge, so they are left out. Like the
    # unread count, only messages from others in the channel's timeline count:
    # roots, and replies also sent to the channel (PCORE-230). Two queries for
    # the messages whatever the number of groups.
    class UnreadsController < BaseController
      include ChannelSummaries

      GROUP_MESSAGE_LIMIT = 20
      EXCERPT_LENGTH = 500

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      def index
        memberships = unread_memberships.to_a
        messages = unread_messages(memberships.map(&:channel_id)).group_by(&:channel_id)

        groups = memberships.filter_map do |membership|
          channel_messages = messages.fetch(membership.channel_id, [])
          next if channel_messages.empty?

          total = channel_messages.first.read_attribute(:unread_total).to_i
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
          .includes(channel: :users)
          .order(Arel.sql("CASE WHEN channel_memberships.starred_at IS NULL THEN 1 ELSE 0 END"))
          .order(Arel.sql("channels.last_message_at DESC NULLS LAST"), "channels.id")
      end

      # The first GROUP_MESSAGE_LIMIT unread messages of each channel, oldest
      # first, each carrying its channel's unread total
      def unread_messages(channel_ids)
        return [] if channel_ids.empty?

        ranked = Message.not_deleted
          .where(channel_id: channel_ids)
          .in_channel_timeline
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

      def message_json(message)
        {
          id: message.id,
          # Set for a reply also sent to the channel; its link opens the thread
          thread_root_id: message.thread_root_id,
          excerpt: message.plain_text.to_s.squish.truncate(EXCERPT_LENGTH),
          created_at: message.created_at.iso8601,
          user: message.author_summary
        }
      end
    end
  end
end
