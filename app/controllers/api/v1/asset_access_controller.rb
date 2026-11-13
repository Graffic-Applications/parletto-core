module Api
  module V1
    # GET /api/v1/auth/asset_access?key=organizations/:id/files/:name
    #
    # Called by the asset Worker (workers/asset-auth) before it serves an
    # organization file from the CDN. The cookie alone only says which
    # organizations the user is in; files embedded in a message also need
    # membership of that message's channel, which only the app knows.
    #
    # The Worker forwards the user's parletto_assets token as a Bearer token.
    # Answers:
    #   204 - the user may read the file (same rule as UploadsController)
    #   401 - missing, invalid or expired token
    #   404 - anything else (not a file key, no such file, not a member), so a
    #         file's existence isn't revealed
    class AssetAccessController < BaseController
      include OrganizationFileAccess

      # The Worker has no session; the asset token is the credential.
      allow_unauthenticated_access
      skip_before_action :load_channels_for_sidebar, :load_organizations_for_sidebar, :set_current_organization,
        :require_two_factor_setup

      ORGANIZATION_FILE_KEY = %r{\Aorganizations/(\d+)/files/[^/]+\z}

      def show
        user = token_user
        return head(:unauthorized) unless user

        match = params[:key].to_s.match(ORGANIZATION_FILE_KEY)
        return head(:not_found) unless match
        organization = user.organizations.find_by(id: match[1].to_i)
        return head(:not_found) unless organization
        # Not until two-factor sign-in is on, if the organization requires it
        return head(:not_found) if user.two_factor_missing_for?(organization)

        blob = ActiveStorage::Blob.find_by(key: match[0])
        return head(:not_found) unless blob && file_readable_by?(blob, user)

        head :no_content
      end

      private

      def token_user
        token = request.authorization.to_s[/\ABearer (.+)\z/, 1]
        return nil if token.blank?

        payload = AssetCookieService.verify!(token)
        user = User.find_by(id: payload["user_id"])
        return nil unless user && session_signed_in?(user, payload)
        user
      rescue AssetCookieService::Error
        nil
      end

      # A token issued in a browser session dies with it (Logout, sign-out
      # elsewhere, password change, account deletion). Tokens without one
      # (issued to a bot, or before tokens carried it) last until they expire.
      def session_signed_in?(user, payload)
        return true unless payload.key?("session_id")

        user.sessions.active.exists?(id: payload["session_id"])
      end
    end
  end
end
