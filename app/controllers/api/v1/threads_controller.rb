module Api
  module V1
    # The Threads page: every thread of the current organization
    # the user started or replied to, in channels and DMs they are still a
    # member of, newest reply first. "New replies" is the thread's
    # ThreadParticipation#unread_count, the same count as the thread badge in
    # the channel: replies from others since the user last opened the thread
    # (ThreadPanel calls mark_read), none while the thread is muted. A reply
    # also sent to the channel is a reply like any other here.
    # A page is a fixed number of queries whatever its size.
    class ThreadsController < BaseController
      include ChannelSummaries

      PER_PAGE = 30
      EXCERPT_LENGTH = 300

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      # GET /api/v1/threads?page=N
      def index
        page = [ params[:page].to_i, 1 ].max
        root_ids = Message.thread_ids_by_newest_reply(current_user, member_channels)
          .drop((page - 1) * PER_PAGE).first(PER_PAGE + 1)
        has_more = root_ids.size > PER_PAGE
        root_ids = root_ids.first(PER_PAGE)
        roots = Message.where(id: root_ids).includes(:user, :channel).index_by(&:id)
          .values_at(*root_ids).compact
        preload_summary_members(roots.map(&:channel))

        last_replies = last_replies_for(root_ids)
        new_counts = ThreadParticipation.where(user: current_user, root_message_id: root_ids)
          .pluck(:root_message_id, :unread_count).to_h

        render json: {
          threads: roots.filter_map do |root|
            last_reply = last_replies[root.id]
            next unless last_reply

            {
              id: root.id,
              channel: channel_summary(root.channel),
              root: message_json(root),
              last_reply: message_json(last_reply),
              reply_count: last_reply.read_attribute(:reply_total).to_i,
              new_reply_count: new_counts.fetch(root.id, 0)
            }
          end,
          page: page,
          has_more: has_more
        }
      end

      # GET /api/v1/threads/unread: how many listed threads have new replies,
      # for the sidebar dot. Starts from the user's unread participations, so
      # only their roots get checked, not every thread the user is in.
      def unread
        listed = Message.not_deleted.where(thread_root_id: nil)
          .where(channel_id: member_channels.select(:id))
          .involving(current_user).with_live_reply
          .where("messages.id = thread_participations.root_message_id")
        count = ThreadParticipation.where(user: current_user)
          .where("thread_participations.unread_count > 0")
          .where("EXISTS (#{listed.select(1).to_sql})")
          .count
        render json: { unread_threads: count }
      end

      private

      def member_channels
        current_organization.channels.not_deleted
          .where(id: current_user.channel_memberships.select(:channel_id))
      end

      # The newest reply of each root, carrying the root's reply total
      def last_replies_for(root_ids)
        return {} if root_ids.empty?

        ranked = Message.not_deleted
          .where(thread_root_id: root_ids)
          .select(
            "messages.*",
            "ROW_NUMBER() OVER (PARTITION BY messages.thread_root_id ORDER BY messages.created_at DESC, messages.id DESC) AS reply_rank",
            "COUNT(*) OVER (PARTITION BY messages.thread_root_id) AS reply_total"
          )

        Message.from(ranked, :messages)
          .where("messages.reply_rank = 1")
          .includes(:user)
          .index_by(&:thread_root_id)
      end

      def message_json(message)
        {
          id: message.id,
          excerpt: message.plain_text.to_s.squish.truncate(EXCERPT_LENGTH),
          created_at: message.created_at.iso8601,
          user: message.author_summary
        }
      end
    end
  end
end
