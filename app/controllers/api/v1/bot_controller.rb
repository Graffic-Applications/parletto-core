module Api
  module V1
    # Who the bot is (PCORE-313), like Slack's auth.test: its user_id is the
    # one on the messages it posted, so a client can skip its own messages in
    # a channel timeline. Never the token or anything about other bots. Bots
    # only. Also its rate limits (PCORE-342), so it can pace itself from the
    # start.
    class BotController < BaseController
      before_action :require_login
      before_action :require_bot

      def show
        organization = current_bot.organization
        render json: {
          bot: {
            id: current_bot.id,
            name: current_bot.name,
            user_id: current_bot.user_id,
            organization: { id: organization.id, name: organization.name },
            created_at: current_bot.created_at.iso8601,
            last_used_at: current_bot.last_used_at&.iso8601
          },
          # PCORE-342: this call has already counted as a read
          rate_limits: bot_rate_limits
        }
      end

      private

      def require_bot
        return if current_bot

        render json: { success: false, errors: [ "Only bots can use this endpoint" ] }, status: :forbidden
      end
    end
  end
end
