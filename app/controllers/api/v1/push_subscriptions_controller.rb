module Api
  module V1
    # Web Push on the current device (PCORE-285), from Settings →
    # Notifications. The browser subscribes with the VAPID public key, then
    # sends its PushSubscription here. People only: a bot token is a 403.
    class PushSubscriptionsController < BaseController
      before_action :require_login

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

      private

      def subscription_params
        params.require(:push_subscription).permit(:endpoint, keys: [ :p256dh, :auth ])
      end
    end
  end
end
