module Api
  module V1
    # The build this server runs, also in the X-Parletto-Build header of
    # every /api/v1 response. The web app asks when it comes back to the
    # foreground (a phone unlocked, a tab switched back to) and on a slow poll,
    # and offers a reload when it differs from the build its page loaded
    # (PCORE-714). Signed in or not: the sign-in page runs the same app.
    class VersionsController < BaseController
      allow_unauthenticated_access
      skip_before_action :ensure_json_request, :set_current_organization, :require_two_factor_setup

      def show
        render json: { build: Parletto.build_id }
      end
    end
  end
end
