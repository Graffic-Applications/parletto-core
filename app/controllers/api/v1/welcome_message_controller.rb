module Api
  module V1
    # The current organization's welcome message (PCORE-259), owners only:
    # plain text or simple markdown, at most 2000 characters, blank to turn it
    # off. People who join afterwards see it once on the dashboard.
    class WelcomeMessageController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_owner

      def show
        render json: welcome_message_json
      end

      # PATCH with message: "..." | "" | null
      def update
        organization = current_organization
        was_on = organization.welcome_message.present?

        if organization.update(welcome_message: params[:message].to_s)
          if organization.welcome_message_previously_changed?
            AuditEvent.record!(organization: organization, actor: current_user, action: "welcome_message_changed",
              metadata: { from_on: was_on, to_on: organization.welcome_message.present? })
          end
          render json: welcome_message_json
        else
          render json: { success: false, errors: organization.errors.full_messages }, status: :unprocessable_entity
        end
      end

      private

      def welcome_message_json
        { success: true, message: current_organization.welcome_message, max_length: Organization::WELCOME_MESSAGE_MAX_LENGTH }
      end
    end
  end
end
