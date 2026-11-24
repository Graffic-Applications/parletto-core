module Api
  module V1
    # "Send feedback" in the user menu. Any signed-in person can send it, 5 an
    # hour; the client attaches the page, the app version and revision as
    # Settings shows them, and the browser's user agent. Server admins
    # (ServerAdmin) read everything sent on the server, newest first, on
    # Settings → Server health; anyone else gets a 404, as from
    # /api/v1/server_health.
    class FeedbackController < BaseController
      PER_PAGE = 50
      MAX_PER_PAGE = 100
      LIMIT_WINDOW = 1.hour

      before_action :require_login
      before_action :require_server_admin, only: :index
      rate_limit to: 5, within: LIMIT_WINDOW, only: :create, by: -> { current_user.id },
        with: -> { rate_limited(LIMIT_WINDOW) }

      # GET /api/v1/feedback?page=N&per_page=50
      def index
        page = [ params[:page].to_i, 1 ].max
        per_page = params[:per_page].present? ? params[:per_page].to_i.clamp(1, MAX_PER_PAGE) : PER_PAGE
        items = FeedbackItem.newest_first.includes(:user, :organization)
          .offset((page - 1) * per_page).limit(per_page + 1).to_a
        has_more = items.size > per_page
        items = items.first(per_page)

        render json: {
          feedback: items.map { |item| item_json(item) },
          page: page,
          per_page: per_page,
          has_more: has_more
        }
      end

      def create
        item = FeedbackItem.new(
          user: current_user,
          organization: open_organization,
          body: params[:body],
          page_url: params[:page_url],
          app_version: params[:app_version],
          revision: params[:revision],
          user_agent: params[:user_agent].presence || request.user_agent
        )

        if item.save
          render json: { feedback: item_json(item) }, status: :created
        else
          render json: { success: false, errors: item.errors.full_messages }, status: :unprocessable_entity
        end
      end

      private

      def require_server_admin
        return if ServerAdmin.allowed?(current_user, current_organization)

        render json: { success: false, errors: [ "Not found" ] }, status: :not_found
      end

      # The organization the person had open, if they still belong to it
      def open_organization
        organization = current_organization
        organization if organization && current_user.member_of?(organization)
      end

      def item_json(item)
        {
          id: item.id,
          body: item.body,
          page_url: item.page_url,
          app_version: item.app_version,
          revision: item.revision,
          user_agent: item.user_agent,
          user: { id: item.user_id, name: item.user.name, email: item.user.email },
          organization: item.organization && { id: item.organization_id, name: item.organization.name },
          created_at: item.created_at.iso8601
        }
      end
    end
  end
end
