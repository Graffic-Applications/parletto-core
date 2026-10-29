module Api
  module V1
    # The Threads page (PCORE-234): every thread of the current organization
    # the user started or replied to, in channels and DMs they are still a
    # member of, newest reply first. "New replies" is the thread's
    # ThreadParticipation#unread_count, the same count as the thread badge in
    # the channel: replies from others since the user last opened the thread
    # (ThreadPanel calls mark_read), none while the thread is muted. A reply
    # also sent to the channel (PCORE-230) is a reply like any other here.
    # A page is three queries whatever its size.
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
        roots = threads.newest_reply_first
          .offset((page - 1) * PER_PAGE).limit(PER_PAGE + 1)
          .includes(:user, channel: :users)
          .to_a
        has_more = roots.size > PER_PAGE
        roots = roots.first(PER_PAGE)

        root_ids = roots.map(&:id)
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
      # for the sidebar dot
      def unread
        count = ThreadParticipation.where(user: current_user, root_message_id: threads.select(:id))
          .where("thread_participations.unread_count > 0")
          .count
        render json: { unread_threads: count }
      end

      private

      def threads
        Message.threads_involving(current_user)
          .where(channel_id: member_channels.select(:id))
      end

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
