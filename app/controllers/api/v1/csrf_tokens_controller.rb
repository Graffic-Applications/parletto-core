module Api
  module V1
    # The session's CSRF token, the one the page's csrf-token meta tag
    # holds, for a signed-in caller that has the session cookie but no page:
    # the Android app's notification Reply and Mark as read (PCORE-693),
    # which send it back as X-CSRF-Token like the web app. A GET, so it
    # changes nothing, and same-origin only: no CORS, so another site can't
    # read it. A bot needs none, and gets the 403 of BOT_ACTIONS.
    class CsrfTokensController < BaseController
      before_action :require_login

      def show
        render json: { token: form_authenticity_token }
      end
    end
  end
end
