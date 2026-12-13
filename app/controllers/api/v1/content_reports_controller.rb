module Api
  module V1
    # "Report message" and "Report user" (see ContentReport). Any member
    # reports a message they can read or a person they can see in the current
    # organization, 20 an hour; anything else is a 404, and their own a 422.
    # Reporting the same thing again while it is still open answers with the
    # open report and tells nobody twice.
    #
    # The organization's owners list them, open or resolved, and resolve or
    # reopen them. They delete the reported message from here, with their
    # usual delete, and remove the member with the endpoint they already
    # have. Anyone else gets a 404 here.
    class ContentReportsController < BaseController
      PER_PAGE = 50
      MAX_PER_PAGE = 100
      LIMIT_WINDOW = 1.hour

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :require_owner, only: [ :index, :update, :destroy_message ]
      rate_limit to: 20, within: LIMIT_WINDOW, only: :create, by: -> { current_user.id },
        with: -> { rate_limited(LIMIT_WINDOW) }

      # GET /reports?status=open|resolved&page=N&per_page=50, newest first,
      # with how many are open for the Settings badge
      def index
        status = ContentReport::STATUSES.include?(params[:status]) ? params[:status] : "open"
        page = [ params[:page].to_i, 1 ].max
        per_page = params[:per_page].present? ? params[:per_page].to_i.clamp(1, MAX_PER_PAGE) : PER_PAGE
        reports = current_organization.content_reports.where(status: status).newest_first
          .includes(:reporter, :reported_user, :resolved_by, message: :channel)
          .offset((page - 1) * per_page).limit(per_page + 1).to_a
        has_more = reports.size > per_page

        render json: {
          success: true,
          reports: reports.first(per_page).map(&:as_client_json),
          open_count: current_organization.content_reports.open.count,
          page: page,
          per_page: per_page,
          has_more: has_more
        }
      end

      # POST /reports { message_id, reason } or { user_id, reason }
      def create
        if params[:message_id].present?
          message = reportable_message
          return not_found unless message
        end
        reported_user = message ? message.author : reportable_user
        return not_found unless reported_user

        if reported_user.id == current_user.id
          return render json: { success: false, errors: [ "You can't report yourself" ] }, status: :unprocessable_entity
        end

        report = current_organization.content_reports.open
          .find_by(reporter: current_user, reported_user: reported_user, message: message)
        report ||= current_organization.content_reports.create!(
          reporter: current_user, reported_user: reported_user, message: message, reason: params[:reason]
        )
        render json: { success: true, report: { id: report.id, status: report.status } }, status: :created
      end

      # PATCH /reports/:id { status: "resolved" | "open" }
      def update
        report = current_organization.content_reports.find(params[:id])
        case params[:status]
        when "resolved" then report.resolve!(by: current_user)
        when "open" then report.reopen!
        else
          return render json: { success: false, errors: [ "Status must be open or resolved" ] }, status: :unprocessable_entity
        end
        render json: { success: true, report: report.as_client_json }
      end

      # DELETE /reports/:id/message: the owner's delete (MessageDeletionService),
      # for the reported message wherever it is, since a report may be about
      # a private channel or DM the owner is not in. Resolves the report.
      def destroy_message
        report = current_organization.content_reports.find(params[:id])
        message = report.message
        return not_found unless message

        unless message.deleted?
          result = MessageDeletionService.delete(message: message, user: current_user, organization: current_organization)
          return render json: { success: false, errors: [ result.error ].compact }, status: :unprocessable_entity unless result.success
        end
        report.resolve!(by: current_user) if report.open?
        render json: { success: true, report: report.reload.as_client_json }
      end

      private

      def require_owner
        not_found unless current_user.owner_of?(current_organization)
      end

      # One someone wrote (not a join line, nor an app's) in a channel or DM
      # of this organization they are in
      def reportable_message
        member_channels = current_organization.channels.not_deleted
          .where(id: current_user.channel_memberships.select(:channel_id))
        message = Message.not_deleted.written.where(channel_id: member_channels.select(:id)).find_by(id: params[:message_id])
        message if message && !message.app_message?
      end

      def reportable_user
        user = current_organization.users.find_by(id: params[:user_id])
        user if user && user_visible?(user.id)
      end
    end
  end
end
