module Api
  module V1
    # The bot's slash commands (BotCommand), like a Slack app's: PUT
    # replaces the whole list, DELETE drops one by name. Members in a channel
    # or DM with the bot see them after "/" and their "/" lists refresh on
    # any change. Bots only.
    class BotCommandsController < BaseController
      before_action :require_login
      before_action :require_bot

      def index
        render json: { success: true, commands: current_bot.commands.order(:name).map(&:as_client_json) }
      end

      # PUT with { commands: [ { name, args, hint } ] }; [] clears the list
      def update
        list = params[:commands]
        unless list.is_a?(Array) && list.all? { |item| item.respond_to?(:permit) }
          return render_errors([ "commands must be a list of { name, args, hint }" ])
        end
        if list.size > BotCommand::MAX_PER_BOT
          return render_errors([ "A bot can register at most #{BotCommand::MAX_PER_BOT} commands" ])
        end

        commands = list.map { |item| current_bot.commands.build(item.permit(:name, :args, :hint).to_h) }
        errors = commands.reject(&:valid?).flat_map { |command| command.errors.full_messages.map { |error| "#{command.name.presence || "name"}: #{error}" } }
        errors += commands.map(&:name).tally.select { |_, count| count > 1 }.keys.map { |name| "/#{name} is listed more than once" }
        return render_errors(errors.uniq) if errors.any?

        BotCommand.transaction do
          current_bot.commands.delete_all
          commands.each(&:save!)
        end
        current_bot.broadcast_commands_changed

        index
      rescue ActiveRecord::RecordNotUnique
        # Another bot took a name at the same moment
        render_errors([ "A command name was just taken by another bot; try again" ])
      end

      def destroy
        command = current_bot.commands.find_by!(name: params[:name].to_s)
        command.destroy!
        current_bot.broadcast_commands_changed

        render json: { success: true }
      end

      private

      def render_errors(errors)
        render json: { success: false, errors: errors }, status: :unprocessable_content
      end

      def require_bot
        return if current_bot

        render json: { success: false, errors: [ "Only bots can use this endpoint" ] }, status: :forbidden
      end
    end
  end
end
