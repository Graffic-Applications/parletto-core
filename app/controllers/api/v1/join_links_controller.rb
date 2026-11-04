module Api
  module V1
    # Shareable invite links of the current organization (PCORE-231). Only
    # owners, shown as admins, list, create and revoke them. The link's URL
    # is only in the create response: the token is stored as a digest.
    # Creating and revoking one is in the audit log (PCORE-308), with its
    # expiry and uses but never the token or URL.
    class JoinLinksController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_owner

      # The links that are not revoked, newest first, each with its status
      def index
        links = current_organization.join_links.not_revoked.includes(:created_by).order(created_at: :desc, id: :desc)
        render json: { success: true, join_links: links.map { |link| join_link_json(link) } }
      end

      # POST with join_link: { expires_in: 1_day | 7_days | 30_days | never, max_uses }
      def create
        expires_in = join_link_params[:expires_in].presence || "7_days"
        unless OrganizationJoinLink::EXPIRY_OPTIONS.key?(expires_in)
          return render json: { success: false, errors: [ "Expiry must be 1 day, 7 days, 30 days or never" ] }, status: :unprocessable_entity
        end

        link = OrganizationJoinLink.transaction do
          current_organization.join_links.create!(
            created_by: current_user,
            expires_at: OrganizationJoinLink.expires_at_for(expires_in),
            max_uses: join_link_params[:max_uses].presence
          ).tap do |created|
            AuditEvent.record!(organization: current_organization, actor: current_user, action: "join_link_created",
              target: created, metadata: { expires_in: expires_in, max_uses: created.max_uses })
          end
        end
        render json: { success: true, join_link: join_link_json(link).merge(url: join_link_url(link.token)) }, status: :created
      end

      # Revoking keeps the row, so the link stays invalid rather than unknown
      def destroy
        link = current_organization.join_links.find(params[:id])
        unless link.revoked?
          OrganizationJoinLink.transaction do
            link.revoke!
            AuditEvent.record!(organization: current_organization, actor: current_user, action: "join_link_revoked",
              target: link, metadata: { uses: link.uses_count, max_uses: link.max_uses, expires_at: link.expires_at&.iso8601 })
          end
        end
        render json: { success: true }
      end

      private

      def join_link_params
        params.fetch(:join_link, {}).permit(:expires_in, :max_uses)
      end

      def join_link_json(link)
        {
          id: link.id,
          status: link.status,
          expires_at: link.expires_at&.iso8601,
          max_uses: link.max_uses,
          uses_count: link.uses_count,
          created_by_name: link.created_by.name,
          created_at: link.created_at.iso8601
        }
      end
    end
  end
end
