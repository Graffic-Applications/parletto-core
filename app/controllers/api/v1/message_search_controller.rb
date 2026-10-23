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

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      def index
        query = params[:q].to_s.squish.first(MAX_QUERY_LENGTH)
        return render json: { query: query, messages: [] } if query.empty?

        messages = Message.search(query, user: current_user, organization: current_organization)
          .includes(:user, channel: :users)

        render json: {
          query: query,
          messages: messages.map { |message| result_json(message, query) }
        }
      end

      private

      def result_json(message, query)
        {
          id: message.id,
          created_at: message.created_at.iso8601,
          thread_root_id: message.thread_root_id,
          excerpt: excerpt(message.plain_text.squish, query),
          channel: channel_summary(message.channel),
          user: { id: message.user.id, name: message.user.name }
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
