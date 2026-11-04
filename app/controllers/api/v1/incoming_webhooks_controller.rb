module Api
  module V1
    # Incoming webhooks of the current organization (PCORE-229). Only owners,
    # shown as admins, list, create and revoke them. The secret URL is in the
    # create response and nowhere else: only the token's digest is stored.
    # Creating and revoking one is in the audit log (PCORE-293), with its name
    # and channel but never the URL.
    class IncomingWebhooksController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :require_owner

      def index
        webhooks = current_organization.incoming_webhooks.includes(:channel, :created_by).order(:created_at, :id)
        render json: { success: true, incoming_webhooks: webhooks.map { |webhook| webhook_json(webhook) } }
      end

      # POST with incoming_webhook: { name, channel_id }. The channel is one of
      # the organization's channels (not a DM) the owner is a member of.
      def create
        channel = current_organization.channels.non_direct.active
          .where(id: current_user.channel_memberships.select(:channel_id))
          .find_by(id: webhook_params[:channel_id])
        webhook = current_organization.incoming_webhooks.build(
          name: webhook_params[:name], channel: channel, created_by: current_user
        )
        token = webhook.generate_token
        IncomingWebhook.transaction do
          webhook.save!
          AuditEvent.record!(organization: current_organization, actor: current_user, action: "incoming_webhook_created",
            target: webhook, metadata: { name: webhook.name, channel_name: webhook.channel.name })
        end

        render json: {
          success: true,
          incoming_webhook: webhook_json(webhook).merge(url: incoming_webhook_post_url(token: token))
        }, status: :created
      end

      # Revoking deletes it, so its URL stops working at once
      def destroy
        webhook = current_organization.incoming_webhooks.includes(:channel).find(params[:id])
        IncomingWebhook.transaction do
          AuditEvent.record!(organization: current_organization, actor: current_user, action: "incoming_webhook_deleted",
            target: webhook, metadata: { name: webhook.name, channel_name: webhook.channel.name })
          webhook.destroy!
        end
        render json: { success: true }
      end

      private

      def require_owner
        return if current_user.owner_of?(current_organization)

        render json: { success: false, errors: [ "Only organization admins can manage incoming webhooks" ] }, status: :forbidden
      end

      def webhook_params
        params.fetch(:incoming_webhook, {}).permit(:name, :channel_id)
      end

      def webhook_json(webhook)
        {
          id: webhook.id,
          name: webhook.name,
          channel: { id: webhook.channel.id, name: webhook.channel.name },
          created_by: { id: webhook.created_by.id, name: webhook.created_by.name },
          created_at: webhook.created_at.iso8601,
          last_used_at: webhook.last_used_at&.iso8601
        }
      end
    end
  end
end
