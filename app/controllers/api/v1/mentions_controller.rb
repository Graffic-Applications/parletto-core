module Api
  module V1
    class MentionsController < BaseController
      include MessagesHelper

      before_action :require_login
      before_action :require_organization

      def index
        mentions = current_user.mentions
          .includes(message: [:channel, :user])
          .order(created_at: :desc)
          .limit(50)
        
        render json: {
          mentions: mentions.map { |m| mention_json(m) }
        }
      end

      private

      def mention_json(mention)
        {
          id: mention.id,
          message_id: mention.message_id,
          channel_id: mention.message.channel_id,
          user_id: mention.user_id,
          created_at: mention.created_at.iso8601,
          message: {
            id: mention.message.id,
            content: highlight_mentions(mention.message.get_html_content, organization: current_organization),
            created_at: mention.message.created_at.iso8601,
            channel: {
              id: mention.message.channel.id,
              name: mention.message.channel.name
            },
            user: {
              id: mention.message.user.id,
              name: mention.message.user.name
            }
          }
        }
      end
    end
  end
end

