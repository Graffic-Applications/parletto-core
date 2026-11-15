module Api
  module V1
    # Message search across the channels and DMs the current user belongs to in
    # the current organization. See Message.search for the scoping.
    class MessageSearchController < BaseController
      include ChannelSummaries

      EXCERPT_LENGTH = 160
      # Characters kept before the match, so a match deep in a long message
      # still shows up in its excerpt
      EXCERPT_LEAD = 50
      MAX_QUERY_LENGTH = 200

      # Nothing here renders the sidebar, and loading it reads every member
      # of every channel the user is in, a large part of a search's time
      # (PCORE-441)
      skip_before_action :load_channels_for_sidebar, :load_organizations_for_sidebar
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      def index
        query = params[:q].to_s.squish.first(MAX_QUERY_LENGTH)
        if query.empty?
          return render json: { query: query, filters: filters_json(Message::SearchQuery.new("")), messages: [], has_more: false, next_before: nil }
        end
        search = Message::SearchQuery.new(query)

        before = nil
        if params[:before].present?
          before = parse_cursor(params[:before])
          return render(json: { error: "Invalid cursor" }, status: :bad_request) unless before
        end

        page = Message.search(search.text, user: current_user, organization: current_organization,
          channel_name: search.channel_name, dm_member_prefix: search.dm_member_prefix,
          author_prefix: search.author_prefix, sent_before: search.before, sent_after: search.after,
          has_link: search.has_link, time_zone: search_time_zone, before: before, archived: search_archived?,
          limit: Message::SEARCH_LIMIT + 1)
          .includes(:user, :channel)
          .to_a
        has_more = page.length > Message::SEARCH_LIMIT
        page = page.first(Message::SEARCH_LIMIT)
        # Only a DM's summary names its members; a busy channel has hundreds
        ActiveRecord::Associations::Preloader.new(records: page.map(&:channel).uniq.select(&:dm?), associations: :users).call

        render json: {
          query: query,
          filters: filters_json(search),
          messages: page.map { |message| result_json(message, search.text) },
          has_more: has_more,
          next_before: has_more ? cursor_for(page.last) : nil
        }
      end

      private

      # The cursor is "<created_at, ISO 8601 with microseconds>_<message id>",
      # so pages stay stable when several messages share a timestamp.
      def cursor_for(message)
        "#{message.created_at.utc.iso8601(6)}_#{message.id}"
      end

      def parse_cursor(value)
        time, id = value.to_s.split("_", 2)
        return nil unless id&.match?(/\A\d+\z/)

        { created_at: Time.iso8601(time), id: id.to_i }
      rescue ArgumentError
        nil
      end

      # People search their archived channels too; a bot only the
      # channels and DMs it can still work in, as its mentions list scopes them
      def search_archived?
        current_bot.nil?
      end

      # The browser's IANA time zone (`tz`), so before:/after: dates start at
      # the user's midnight. Unknown or missing means UTC.
      def search_time_zone
        ActiveSupport::TimeZone[params[:tz].to_s] if params[:tz].present?
      end

      # The parsed filters, so the client can show them without parsing again.
      # A channel name that matches none of the user's channels comes back with
      # a null id (and the search finds nothing). Dates are YYYY-MM-DD.
      def filters_json(search)
        channel = nil
        if search.channel_name
          found = Message.search_channel(search.channel_name, user: current_user, organization: current_organization,
            archived: search_archived?)
          channel = { id: found&.id, name: found&.name || search.channel_name }
        end
        {
          channel: channel,
          dm: search.dm_member_prefix,
          from: search.author_prefix,
          before: search.before&.iso8601,
          after: search.after&.iso8601,
          has_link: search.has_link
        }
      end

      def result_json(message, query)
        {
          id: message.id,
          created_at: message.created_at.iso8601,
          thread_root_id: message.thread_root_id,
          excerpt: excerpt(message.plain_text.squish, query),
          channel: channel_summary(message.channel),
          user: message.author_summary
        }
      end

      def excerpt(text, query)
        match_at = text.downcase.index(query.downcase).to_i
        return text.truncate(EXCERPT_LENGTH) if match_at <= EXCERPT_LEAD

        "…#{text[(match_at - EXCERPT_LEAD)..]}".truncate(EXCERPT_LENGTH)
      end
    end
  end
end
