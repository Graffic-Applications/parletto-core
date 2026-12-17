module Api
  module V1
    # The slash commands of the bots in a channel or DM, for the
    # composer's "/" list, and running one. Running a command posts no
    # message: it records a CommandInvocation that the bot reads from its
    # event feed. Members only; everyone else gets a 404.
    class ChannelCommandsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      before_action :require_channel_membership

      def index
        commands = BotCommand.for_channel(@channel)
        render json: {
          success: true,
          commands: commands.map { |command| command.as_client_json.merge(bot: { id: command.bot.id, name: command.bot.name }) }
        }
      end

      # POST /channels/:channel_id/commands/:name with text, what followed
      # the name
      def create
        command = BotCommand.for_channel(@channel).find_by!(name: params[:name].to_s.downcase)
        if @channel.archived?
          error = @channel.read_only? ? Channel::READ_ONLY_ERROR : Channel::ARCHIVED_ERROR
          return render json: { success: false, errors: [ error ] }, status: :forbidden
        end

        invocation = CommandInvocation.create!(bot: command.bot, user: current_user, channel: @channel,
          name: command.name, text: params[:text].to_s.strip)
        OutgoingWebhookJob.enqueue_for_command(invocation)

        render json: {
          success: true,
          invocation: { id: invocation.id, name: invocation.name, bot: { id: command.bot.id, name: command.bot.name } }
        }, status: :created
      end
    end
  end
end
