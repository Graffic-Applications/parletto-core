module Api
  module V1
    # GET /api/v1/organization/analytics: the current organization's
    # Organization::Analytics, owners only (403 for anyone else) and people
    # only (a bot token gets 403 from BaseController). Counts, never content.
    # Kept for CACHE_FOR per organization and viewer, since the viewer
    # decides which private channels are listed.
    class OrganizationAnalyticsController < BaseController
      CACHE_FOR = 10.minutes

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_owner

      def show
        analytics = Rails.cache.fetch([ "organization_analytics", current_organization.id, current_user.id ], expires_in: CACHE_FOR) do
          Organization::Analytics.new(organization: current_organization, viewer: current_user).as_json
        end
        render json: analytics
      end
    end
  end
end
