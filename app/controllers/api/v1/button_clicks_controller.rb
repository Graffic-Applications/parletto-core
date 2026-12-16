module Api
  module V1
    # A member clicking one of the buttons a bot posted under its message
    # (Message#buttons). The choice is recorded (ButtonClick), everyone in
    # the channel sees it under the buttons, and the bot reads it from its
    # event feed with clicks_after. Clicking another button replaces the
    # member's choice. Members only, and not bots: everyone else gets a 404,
    # a bot a 403.
    class ButtonClicksController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      before_action :require_channel_membership

      # POST /channels/:channel_id/messages/:id/buttons/:button_id
      def create
        message = @channel.messages.not_deleted.find(params[:id])
        return not_found unless message.button(params[:button_id].to_s)

        if @channel.archived?
          error = @channel.read_only? ? Channel::READ_ONLY_ERROR : Channel::ARCHIVED_ERROR
          return render json: { success: false, errors: [ error ] }, status: :forbidden
        end

        if ButtonClick.choose!(message: message, user: current_user, button_id: params[:button_id].to_s)
          ButtonClick.broadcast_update(message)
        end

        message.button_clicks.reset
        render json: {
          success: true,
          message_id: message.id,
          buttons: message.buttons,
          button_choices: message.button_choices
        }
      end
    end
  end
end
