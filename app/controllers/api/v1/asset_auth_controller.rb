module Api
  module V1
    class AssetAuthController < BaseController
      before_action :require_login

      # POST /api/v1/auth/asset_token
      #
      # Sets a signed cookie used by the assets CDN (Cloudflare Worker) to authorize
      # requests to static, cacheable asset URLs.
      def asset_token
        token = AssetCookieService.issue_for_user(user: current_user)

        domain = AssetCookieService.cookie_domain

        # For cross-site cookies (app.<domain>.com -> assets.<domain>.com),
        # we need SameSite=None and Secure=true.
        #
        # In development on HTTP localhost, we use SameSite=Lax and Secure=false,
        # which means cross-site CDN won't work - the app falls back to presigned URLs.
        is_https = request.ssl? || request.headers["X-Forwarded-Proto"] == "https"

        cookie_options = {
          value: token,
          httponly: true,
          path: "/",
          expires: 24.hours.from_now
        }

        if is_https
          # Cross-site cookies require SameSite=None + Secure
          cookie_options[:secure] = true
          cookie_options[:same_site] = :none
        else
          # HTTP: cross-site won't work, but cookie will at least be set
          cookie_options[:secure] = false
          cookie_options[:same_site] = :lax
        end

        cookie_options[:domain] = domain if domain.present?

        cookies[AssetCookieService.cookie_name] = cookie_options

        render json: { success: true }
      rescue AssetCookieService::Misconfigured => e
        render json: { success: false, errors: [ e.message ] }, status: :internal_server_error
      end
    end
  end
end
