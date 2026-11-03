module Api
  module V1
    # Two-factor sign-in in Settings → About Me (PCORE-271). Setup returns a
    # new secret and its QR code; turning it on takes a code from the app and
    # the current password, and answers with the recovery codes, the only time
    # they are shown. Turning it off takes a current code or a recovery code.
    class TwoFactorController < BaseController
      include CurrentPasswordConfirmation

      LIMIT_WINDOW = 3.minutes
      CODE_INCORRECT = "That code didn't work. Try again.".freeze

      before_action :require_login
      # Setting it up is what an organization requiring it asks for (PCORE-276)
      skip_before_action :require_two_factor_setup
      # Wrong codes are limited like the sign-in code step, per user
      rate_limit to: 10, within: LIMIT_WINDOW, only: %i[create destroy], by: -> { current_user.id },
        with: -> { rate_limited(LIMIT_WINDOW) }
      before_action :require_enabled, only: :destroy
      before_action :require_disabled, only: %i[setup create]

      def setup
        current_user.start_two_factor_setup!
        uri = current_user.otp_provisioning_uri
        render json: {
          secret: current_user.otp_secret,
          otpauth_uri: uri,
          qr_svg: RQRCode::QRCode.new(uri).as_svg(module_size: 4, use_path: true, viewbox: true, standalone: true)
        }
      end

      def create
        unless current_password_confirmed?
          return render json: { errors: [ CURRENT_PASSWORD_INCORRECT ] }, status: :unprocessable_entity
        end

        recovery_codes = User.transaction do
          current_user.enable_two_factor!(params[:otp_code]).tap do |codes|
            AuditEvent.record_for_organizations_of!(current_user, action: "two_factor_enabled") if codes
          end
        end
        if recovery_codes
          render json: { success: true, recovery_codes: recovery_codes }
        else
          render json: { errors: [ CODE_INCORRECT ] }, status: :unprocessable_entity
        end
      end

      def destroy
        if current_user.verify_two_factor!(params[:otp_code])
          User.transaction do
            current_user.disable_two_factor!
            AuditEvent.record_for_organizations_of!(current_user, action: "two_factor_disabled")
          end
          render json: { success: true }
        else
          render json: { errors: [ CODE_INCORRECT ] }, status: :unprocessable_entity
        end
      end

      private

      def require_enabled
        render json: { errors: [ "Two-factor sign-in is off." ] }, status: :unprocessable_entity unless current_user.two_factor_enabled?
      end

      def require_disabled
        render json: { errors: [ "Two-factor sign-in is already on." ] }, status: :unprocessable_entity if current_user.two_factor_enabled?
      end
    end
  end
end
