module Api
  module V1
    # The Threads page: every thread of the current organization
    # the user started or replied to, in channels and DMs they are still a
    # member of, those with new replies first, then newest reply first, as in
    # Slack. Opening the channel leaves them new. "New replies" is the thread's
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
        # Threads with new replies first, as in Slack, each part newest reply first
        with_new = ThreadParticipation.where(user: current_user, root_message_id: root_ids)
          .where("unread_count > 0").pluck(:root_message_id).to_set
        root_ids = root_ids.partition { |id| with_new.include?(id) }.flatten
          .drop((page - 1) * PER_PAGE).first(PER_PAGE + 1)
        has_more = root_ids.size > PER_PAGE
        root_ids = root_ids.first(PER_PAGE)
        roots = Message.where(id: root_ids).includes(:user, :channel).index_by(&:id)
          .values_at(*root_ids).compact
        preload_summary_members(roots.map(&:channel))

        last_replies = last_replies_for(root_ids)
        new_counts = ThreadParticipation.where(user: current_user, root_message_id: root_ids)
          .pluck(:root_message_id, :unread_count).to_h
        first_new = first_new_replies_for(root_ids.select { |id| new_counts[id].to_i > 0 })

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
              new_reply_count: new_counts.fetch(root.id, 0),
              # The oldest reply the user hasn't seen, where the row opens
              # the thread; nil without new replies
              first_new_reply_id: first_new[root.id]
            }
          end,
          page: page,
          has_more: has_more
        }
      end

      # GET /api/v1/threads/unread: how many listed threads have new replies,
      # for the sidebar's bold Threads item, and how many of those new
      # replies mention the user, for its badge. Starts from the user's
      # unread participations, so only their roots get checked, not every
      # thread the user is in.
      def unread
        listed = Message.not_deleted.where(thread_root_id: nil)
          .where(channel_id: member_channels.select(:id))
          .involving(current_user).with_live_reply
          .where("messages.id = thread_participations.root_message_id")
        unread = ThreadParticipation.where(user: current_user)
          .where("thread_participations.unread_count > 0")
          .where("EXISTS (#{listed.select(1).to_sql})")
        mentions = Mention.where(user: current_user)
          .joins(:message).merge(Message.not_deleted)
          .where("messages.user_id <> :id OR messages.app_name IS NOT NULL", id: current_user.id)
          .where(messages: { thread_root_id: unread.select(:root_message_id) })
          .joins("INNER JOIN thread_participations ON thread_participations.root_message_id = messages.thread_root_id " \
            "AND thread_participations.user_id = mentions.user_id")
          .where("thread_participations.last_read_at IS NULL OR messages.created_at > thread_participations.last_read_at")
        render json: { unread_threads: unread.count, unread_mentions: mentions.count }
      end

      private

      def member_channels
        current_organization.channels.not_deleted
          .where(id: current_user.channel_memberships.select(:channel_id))
      end

      # Per root, the oldest reply from someone else since the user last
      # opened the thread, in one query
      def first_new_replies_for(root_ids)
        return {} if root_ids.empty?

        Message.not_deleted.where(thread_root_id: root_ids)
          .joins("INNER JOIN thread_participations ON thread_participations.root_message_id = messages.thread_root_id")
          .where(thread_participations: { user_id: current_user.id })
          .where("thread_participations.last_read_at IS NULL OR messages.created_at > thread_participations.last_read_at")
          .where("messages.user_id <> :id OR messages.app_name IS NOT NULL", id: current_user.id)
          .group(:thread_root_id).minimum(:id)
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
