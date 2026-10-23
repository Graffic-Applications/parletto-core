module Api
  module V1
    # Organization dashboard shown on the /channels landing page: a fixed set of
    # widgets (unread channels, recent mentions, recent threads) for the current user.
    class DashboardController < BaseController
      WIDGET_LIMIT = 5
      EXCERPT_LENGTH = 140
      LAST_REPLY_AT_SQL = "(SELECT MAX(replies.created_at) FROM messages replies " \
        "WHERE replies.thread_root_id = messages.id AND replies.deleted_at IS NULL) AS last_reply_at".freeze

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      def show
        render json: {
          unread_channels: unread_channels,
          recent_mentions: recent_mentions,
          recent_threads: recent_threads,
          invite_team: invite_team?
        }
      end

      private

      # An owner alone in the organization, with nobody invited yet, gets a nudge to invite their team.
      def invite_team?
        current_user.owner_of?(current_organization) &&
          current_organization.organization_memberships.count == 1 &&
          !current_organization.pending_invitations.exists?
      end

      def member_channels
        current_organization.channels.active.where(id: current_user.channel_memberships.select(:channel_id))
      end

      def unread_channels
        memberships = current_user.channel_memberships
          .joins(:channel)
          .merge(member_channels)
          .where(muted: false)
          .where("channel_memberships.unread_count > 0")
          .includes(channel: :users)
          .order(Arel.sql("channels.last_message_at DESC NULLS LAST"))
          .limit(WIDGET_LIMIT)

        memberships.map do |membership|
          channel_summary(membership.channel).merge(unread_count: membership.unread_count)
        end
      end

      def recent_mentions
        mentions = current_user.mentions
          .joins(:message)
          .merge(Message.not_deleted)
          .where(messages: { channel_id: member_channels.select(:id) })
          .includes(message: [ :user, :rich_text_content, { channel: :users } ])
          .order(created_at: :desc)
          .limit(WIDGET_LIMIT)

        mentions.map do |mention|
          message = mention.message
          {
            id: mention.id,
            created_at: mention.created_at.iso8601,
            thread_root_id: message.thread_root_id || message.id,
            channel: channel_summary(message.channel),
            message: message_summary(message)
          }
        end
      end

      def recent_threads
        roots = Message.not_deleted
          .where(id: ThreadParticipation.where(user: current_user).select(:root_message_id))
          .where(channel_id: member_channels.select(:id))
          .where("messages.replies_count > 0")
          .includes(:user, :rich_text_content, channel: :users)
          .select("messages.*", LAST_REPLY_AT_SQL)
          .order(Arel.sql("last_reply_at DESC NULLS LAST"))
          .limit(WIDGET_LIMIT)

        unread_by_root = ThreadParticipation.where(user: current_user, root_message_id: roots.map(&:id))
          .pluck(:root_message_id, :unread_count).to_h

        roots.map do |root|
          last_reply_at = root.read_attribute(:last_reply_at)
          {
            id: root.id,
            reply_count: root.replies_count,
            unread_count: unread_by_root.fetch(root.id, 0),
            last_reply_at: last_reply_at && Time.zone.parse(last_reply_at.to_s).iso8601,
            channel: channel_summary(root.channel),
            message: message_summary(root)
          }
        end
      end

      def channel_summary(channel)
        {
          id: channel.id,
          name: channel.dm? ? dm_display_name(channel) : channel.name,
          kind: channel.dm? ? "direct_message" : channel.kind
        }
      end

      def dm_display_name(channel)
        others = channel.users.reject { |user| user.id == current_user.id }
        return current_user.name if others.empty?

        names = others.first(3).map(&:name).join(", ")
        others.size > 3 ? "#{names}, …" : names
      end

      def message_summary(message)
        {
          id: message.id,
          excerpt: message.content.to_plain_text.squish.truncate(EXCERPT_LENGTH),
          created_at: message.created_at.iso8601,
          user: { id: message.user.id, name: message.user.name }
        }
      end
    end
  end
end
