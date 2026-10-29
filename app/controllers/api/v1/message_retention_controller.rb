module Api
  module V1
    # How long the current organization keeps messages (PCORE-249). Owners,
    # shown as admins, pick 30, 90 or 365 days, or null to keep them forever
    # (the default). DeleteExpiredMessagesJob deletes older messages every night.
    class MessageRetentionController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_owner

      def show
        render json: retention_json
      end

      # PATCH with days: 30 | 90 | 365 | null
      def update
        organization = current_organization
        from = organization.message_retention_days
        days = params[:days].presence
        # "abc" would cast to nil, which keeps messages forever; refuse it instead
        if days && !Integer(days, exception: false)
          return render json: { success: false, errors: [ "Message retention must be 30, 90 or 365 days, or empty to keep messages forever" ] }, status: :unprocessable_entity
        end

        if organization.update(message_retention_days: days)
          if from != organization.message_retention_days
            AuditEvent.record!(organization: organization, actor: current_user, action: "message_retention_changed",
              metadata: { from: from, to: organization.message_retention_days })
          end
          render json: retention_json
        else
          render json: { success: false, errors: organization.errors.full_messages }, status: :unprocessable_entity
        end
      end

      private

      def retention_json
        { success: true, days: current_organization.message_retention_days, options: Organization::MESSAGE_RETENTION_DAYS }
      end
    end
  end
end
