module Api
  module V1
    # Web Push on the current device (PCORE-285), from Settings →
    # Notifications. The browser subscribes with the VAPID public key, then
    # sends its PushSubscription here. People only: a bot token is a 403.
    class PushSubscriptionsController < BaseController
      TEST_LIMIT = 5
      TEST_WINDOW = 1.minute
      TEST_URL = "/user/settings/notifications".freeze
      GONE_ERROR = "This device is no longer subscribed. Turn the switch off and on again.".freeze

      before_action :require_login
      rate_limit to: TEST_LIMIT, within: TEST_WINDOW, only: :send_test, by: -> { current_user.id },
        with: -> { rate_limited(TEST_WINDOW) }

      def vapid_public_key
        render json: { vapid_public_key: WebPushKeys.public_key }
      end

      # POST with push_subscription: { endpoint, keys: { p256dh, auth } },
      # the shape of PushSubscription.toJSON()
      def create
        subscription = PushSubscription.subscribe!(
          user: current_user,
          session: Current.session,
          endpoint: subscription_params[:endpoint].to_s,
          p256dh: subscription_params.dig(:keys, :p256dh).to_s,
          auth: subscription_params.dig(:keys, :auth).to_s,
          user_agent: request.user_agent
        )
        render json: { push_subscription: { id: subscription.id, endpoint: subscription.endpoint } }, status: :created
      end

      # DELETE with push_subscription: { endpoint }. Only the current user's;
      # an endpoint that isn't theirs (or is already gone) is still a success,
      # since the browser has unsubscribed either way.
      def destroy
        current_user.push_subscriptions.where(endpoint: subscription_params[:endpoint].to_s).delete_all
        render json: { success: true }
      end

      # POST with push_subscription: { endpoint } (PCORE-301): sends one test
      # notification to this device, so its person can see the whole path
      # (permission, service worker, push service, encryption) work. Only a
      # subscription of the current user made in the current session; the
      # push goes to it alone, right away. A push service that no longer knows
      # it gets it deleted, as in WebPushJob.
      def send_test
        subscription = current_user.push_subscriptions
          .find_by!(endpoint: subscription_params[:endpoint].to_s, session: Current.session)

        case WebPush.deliver(subscription, test_payload)
        when :delivered
          subscription.update_column(:last_used_at, Time.current)
          render json: {}
        when :gone
          subscription.delete
          render json: { error: GONE_ERROR }, status: :gone
        end
      rescue WebPush::Error => e
        Rails.logger.warn("PushSubscriptionsController: test push to subscription #{subscription.id} failed: #{e.message}")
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

      def subscription_params
        params.require(:push_subscription).permit(:endpoint, keys: [ :p256dh, :auth ])
      end
    end
  end
end
