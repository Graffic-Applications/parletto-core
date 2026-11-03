module Api
  module V1
    # Outgoing webhooks of the current organization (PCORE-272). Only owners,
    # shown as admins, list, create, enable and delete them. The token is in
    # the create response and nowhere else.
    class OutgoingWebhooksController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :require_owner
      before_action :set_webhook, only: [ :destroy, :enable ]

      def index
        webhooks = current_organization.outgoing_webhooks.includes(:channels, :created_by).order(:created_at, :id)
        render json: { success: true, outgoing_webhooks: webhooks.map { |webhook| webhook_json(webhook) } }
      end

      # POST with outgoing_webhook: { name, url, channel_ids, trigger_words }.
      # The channels are active public channels of the organization the owner
      # is a member of; trigger_words is a list or a comma-separated string.
      def create
        channel_ids = Array(webhook_params[:channel_ids]).map(&:to_s).uniq
        channels = current_organization.channels.public_channels.active
          .where(id: current_user.channel_memberships.select(:channel_id))
          .where(id: channel_ids).to_a
        if channels.size != channel_ids.size
          return render json: { errors: [ "Pick public channels you are in" ] }, status: :unprocessable_entity
        end

        webhook = current_organization.outgoing_webhooks.build(
          name: webhook_params[:name], url: webhook_params[:url], channels: channels, created_by: current_user
        )
        webhook.trigger_word_list = webhook_params[:trigger_words]
        webhook.generate_token

        OutgoingWebhook.transaction do
          webhook.save!
          AuditEvent.record!(organization: current_organization, actor: current_user, action: "outgoing_webhook_created",
            target: webhook, metadata: { name: webhook.name })
        end

        render json: { success: true, outgoing_webhook: webhook_json(webhook).merge(token: webhook.token) }, status: :created
      rescue ActiveRecord::RecordInvalid
        render json: { errors: webhook.errors.full_messages }, status: :unprocessable_entity
      end

      # Deleting it stops sending at once; deliveries already queued are dropped
      def destroy
        OutgoingWebhook.transaction do
          AuditEvent.record!(organization: current_organization, actor: current_user, action: "outgoing_webhook_deleted",
            target: @webhook, metadata: { name: @webhook.name })
          @webhook.destroy!
        end
        render json: { success: true }
      end

      def enable
        @webhook.enable!
        render json: { success: true, outgoing_webhook: webhook_json(@webhook) }
      end

      private

      def require_owner
        return if current_user.owner_of?(current_organization)

        render json: { success: false, errors: [ "Only organization admins can manage outgoing webhooks" ] }, status: :forbidden
      end

      def set_webhook
        @webhook = current_organization.outgoing_webhooks.find(params[:id])
      end

      def webhook_params
        params.fetch(:outgoing_webhook, {}).permit(:name, :url, :trigger_words, channel_ids: [], trigger_words: [])
      end

      def webhook_json(webhook)
        {
          id: webhook.id,
          name: webhook.name,
          url: webhook.url,
          channels: webhook.channels.sort_by(&:name).map { |channel| { id: channel.id, name: channel.name } },
          trigger_words: webhook.trigger_word_list,
          created_by: { id: webhook.created_by.id, name: webhook.created_by.name },
          created_at: webhook.created_at.iso8601,
          last_status: webhook.last_status,
          last_delivered_at: webhook.last_delivered_at&.iso8601,
          last_error: webhook.last_error,
          last_error_at: webhook.last_error_at&.iso8601,
          consecutive_failures: webhook.consecutive_failures,
          disabled_at: webhook.disabled_at&.iso8601
        }
      end
    end
  end
end
