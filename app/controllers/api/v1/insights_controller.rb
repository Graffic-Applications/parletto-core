module Api
  module V1
    # Organization insights, owners only: for the last 7 and 30
    # days, the members who posted out of all members, the messages posted, the
    # busiest channels and the members who joined. Computed from messages,
    # channels and organization memberships with a fixed number of aggregate
    # queries (four), whatever the size of the organization. Deleted messages
    # and deleted channels count out; archived channels and direct messages
    # aren't in the channel list.
    class InsightsController < BaseController
      WINDOWS = [ 7, 30 ].freeze
      TOP_CHANNELS = 10
      # Marks the queries below, so a test can count them on any adapter
      ANNOTATION = "insights".freeze

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_owner

      def show
        now = Time.current
        since = WINDOWS.index_with { |days| now - days.days }
        members = membership_counts(since)
        messages = message_counts(since)

        render json: {
          generated_at: now.iso8601,
          member_count: members[:total],
          windows: WINDOWS.map do |days|
            {
              days: days,
              active_members: messages[:active_members][days],
              messages: messages[:messages][days],
              new_members: members[:new][days],
              top_channels: top_channels(since[days])
            }
          end
        }
      end

      private

      # One query: every member, and those who joined in each window
      def membership_counts(since)
        columns = [ Arel.sql("COUNT(*)") ] + WINDOWS.map do |days|
          sql("SUM(CASE WHEN organization_memberships.created_at >= ? THEN 1 ELSE 0 END)", since[days])
        end
        total, *joined = current_organization.organization_memberships.annotate(ANNOTATION).pick(*columns)
        { total: total.to_i, new: WINDOWS.zip(joined.map(&:to_i)).to_h }
      end

      # One query: messages posted in each window, and how many of today's
      # members posted them. Bots and people who left post but aren't members.
      def message_counts(since)
        columns = WINDOWS.flat_map do |days|
          [
            sql("SUM(CASE WHEN messages.created_at >= ? THEN 1 ELSE 0 END)", since[days]),
            sql("COUNT(DISTINCT CASE WHEN messages.created_at >= ? AND organization_memberships.id IS NOT NULL THEN messages.user_id END)", since[days])
          ]
        end
        # A join line is nobody's activity
        row = Message.not_deleted.written
          .joins(:channel).merge(Channel.not_deleted.where(organization_id: current_organization.id))
          .joins("LEFT JOIN organization_memberships ON organization_memberships.user_id = messages.user_id " \
                 "AND organization_memberships.organization_id = channels.organization_id")
          .where(messages: { created_at: since.values.min.. })
          .annotate(ANNOTATION)
          .pick(*columns)
        counts = WINDOWS.zip(row.map(&:to_i).each_slice(2)).to_h
        {
          messages: counts.transform_values(&:first),
          active_members: counts.transform_values(&:last)
        }
      end

      # One query per window: the busiest open channels, quiet ones last with 0
      def top_channels(since)
        current_organization.channels.active.non_direct
          .joins(sql("LEFT JOIN messages ON messages.channel_id = channels.id " \
                     "AND messages.deleted_at IS NULL AND messages.created_at >= ?", since))
          .group("channels.id", "channels.name", "channels.kind")
          .order(Arel.sql("COUNT(messages.id) DESC"), "channels.name", "channels.id")
          .limit(TOP_CHANNELS)
          .annotate(ANNOTATION)
          .pluck("channels.id", "channels.name", "channels.kind", Arel.sql("COUNT(messages.id)"))
          .map do |id, name, kind, count|
            { id: id, name: name, private: kind == "private_channel", messages: count.to_i }
          end
      end

      def sql(fragment, *binds)
        Arel.sql(ActiveRecord::Base.sanitize_sql_array([ fragment, *binds ]))
      end
    end
  end
end
