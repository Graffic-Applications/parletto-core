module Api
  module V1
    # Any /api/v1 path no route matches, say a typo like
    # /api/v1/channel/1: a JSON 404 in the bot error shape for everyone, with
    # a session, without one, and whatever the Accept header, so a client
    # that parses JSON still reads the failure. A valid bot token gets it as
    # one of its reads; a bad one is still the usual 401, counted against the
    # failed-token limit. It changes nothing, so a POST without a CSRF token
    # is a 404 too, not a 422.
    class NotFoundController < BaseController
      allow_unauthenticated_access
      skip_forgery_protection
      skip_before_action :ensure_json_request, :set_current_organization, :require_two_factor_setup

      def show
        render json: { success: false, errors: [ "Not found" ] }, status: :not_found
      end
    end
  end
end
