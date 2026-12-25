module Api
  module V1
    # The current user's unsent composer drafts in the current organization,
    # so a draft typed on one device turns up in the same composer on the
    # others (Draft). A draft is for a channel or DM the user is a member of,
    # or a thread in one (parent_message_id is its root); anything else is a
    # 404. Saving and removing push a draft_update to the user's own
    # NotificationsChannel stream only.
    class DraftsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_target, only: [ :update, :destroy ]

      # GET /drafts: the drafts the user can still see, newest first
      def index
        drafts = Draft.visible_to(current_user, current_organization).order(updated_at: :desc, id: :desc)
        render json: { success: true, drafts: drafts.map(&:as_client_json) }
      end

      # PUT /drafts { channel_id, parent_message_id?, body }: saves it, or
      # removes it when body has no text
      def update
        draft = Draft.save_for(user: current_user, channel: @channel, parent_message: @parent_message,
          body: params[:body].to_s)
        render json: { success: true, draft: draft&.as_client_json }
      end

      # DELETE /drafts?channel_id=&parent_message_id=; idempotent. removed_at
      # lets the client ignore late pushes of saves from before the removal
      def destroy
        removed_at = Time.current
        Draft.discard_for(user: current_user, channel: @channel, parent_message: @parent_message)
        render json: { success: true, removed_at: removed_at.iso8601(3) }
      end

      private

      def set_target
        @channel = current_organization.channels.not_deleted
          .where(id: current_user.channel_memberships.select(:channel_id))
          .find(params[:channel_id])
        @parent_message = if params[:parent_message_id].present?
          @channel.messages.not_deleted.where(thread_root_id: nil).find(params[:parent_message_id])
        end
      end
    end
  end
end
