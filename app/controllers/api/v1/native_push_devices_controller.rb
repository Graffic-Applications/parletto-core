module Api
  module V1
    # Native push on the current device, from Settings → Notifications inside
    # the iOS or Android app. The app registers with APNs or FCM, then sends
    # the token here; it is tied to the current session, as a Web Push
    # subscription is. People only: a bot token is a 403.
    class NativePushDevicesController < BaseController
      TEST_LIMIT = 5
      TEST_WINDOW = 1.minute
      TEST_URL = "/user/settings/notifications".freeze
      GONE_ERROR = "This device is no longer registered. Turn the switch off and on again.".freeze

      before_action :require_login
      rate_limit to: TEST_LIMIT, within: TEST_WINDOW, only: :send_test, by: -> { current_user.id },
        with: -> { rate_limited(TEST_WINDOW) }

      # The platforms this server can push to: those whose APNs or FCM keys
      # are set (NativePush). The app offers the switch only for its own.
      def platforms
        render json: { platforms: NativePush.platforms }
      end

      # POST with native_push_device: { platform, token, actions }. actions
      # is true from an Android app that shows Reply and Mark as read on its
      # notifications (PCORE-693); an older app leaves it out.
      def create
        device = NativePushDevice.register!(
          user: current_user,
          session: Current.session,
          platform: device_params[:platform].to_s,
          token: device_params[:token].to_s,
          user_agent: request.user_agent,
          actions: ActiveModel::Type::Boolean.new.cast(device_params[:actions]) || false
        )
        render json: { native_push_device: { id: device.id, platform: device.platform } }, status: :created
      end

      # DELETE with native_push_device: { token }. Only the current user's;
      # a token that isn't theirs (or is already gone) is still a success.
      def destroy
        current_user.native_push_devices.where(token: device_params[:token].to_s).delete_all
        render json: { success: true }
      end

      # POST with native_push_device: { token }: one test notification to
      # this device, registered in the current session. A token the
      # provider no longer knows gets the device deleted, as in WebPushJob.
      def send_test
        device = current_user.native_push_devices
          .find_by!(token: device_params[:token].to_s, session: Current.session)

        result = NativePush.session { |push| push.deliver(device, test_payload) }
        case result
        when :delivered
          device.update_column(:last_used_at, Time.current)
          render json: {}
        when :gone
          device.delete
          render json: { error: GONE_ERROR }, status: :gone
        when :off
          render json: { error: "This server can't send notifications to the app." }, status: :service_unavailable
        end
      rescue NativePush::Error => e
        Rails.logger.warn("NativePushDevicesController: test push to device #{device.id} failed: #{e.message}")
        error = e.status ? "The push service refused the notification (#{e.status})." : "The push service couldn't be reached."
        render json: { error: error }, status: :bad_gateway
      end

      private

      def test_payload
        {
          title: "Parletto",
          body: "Test notification from #{current_organization&.name.presence || 'Parletto'}",
          tag: "test",
          url: TEST_URL
        }
      end

      def device_params
        params.require(:native_push_device).permit(:platform, :token, :actions)
      end
    end
  end
end
