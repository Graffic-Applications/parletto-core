module Api
  module V1
    # "Where you're signed in" in Settings → About Me (PCORE-273): the current
    # user's active sessions, and signing out one or all of the others. A
    # session that isn't the user's own is a 404. The current one is signed
    # out with Logout, not here, so it's a 422.
    class SessionsController < BaseController
      before_action :require_login
      # Signing out other sessions is part of the account (PCORE-276)
      skip_before_action :require_two_factor_setup

      def index
        render json: {
          sessions: own_sessions.order(last_seen_at: :desc, id: :desc).map { |signed_in| session_json(signed_in) }
        }
      end

      def destroy
        signed_in = own_sessions.find(params[:id])
        if signed_in.id == Current.session.id
          return render json: { errors: [ "Use Logout to sign out of this device." ] }, status: :unprocessable_entity
        end

        signed_in.destroy!
        render json: { success: true }
      end

      # DELETE /api/v1/sessions: every session but this one, expired ones too
      def destroy_others
        signed_out = current_user.sessions.where.not(id: Current.session.id).destroy_all
        render json: { success: true, signed_out: signed_out.size }
      end

      private

      def own_sessions
        current_user.sessions.active
      end

      def session_json(signed_in)
        {
          id: signed_in.id,
          user_agent: signed_in.user_agent,
          ip_address: signed_in.ip_address,
          created_at: signed_in.created_at,
          last_seen_at: signed_in.last_seen_at,
          current: signed_in.id == Current.session.id
        }
      end
    end
  end
end
