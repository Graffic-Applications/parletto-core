module Api
  module V1
    # "Block user", private to the current user (see UserBlock). A block
    # holds in every organization the two share, so the list is the user's
    # whole list. Anyone the user can see in the current organization can be
    # blocked, but not themselves; anyone else gets a 404, as from People.
    # Listing and unblocking need no organization: Settings → Blocked people
    # is the account's. Blocking and unblocking are idempotent, and nobody is
    # told.
    class BlocksController < BaseController
      before_action :require_login
      before_action :require_organization, only: :create
      before_action :require_organization_membership, only: :create

      # Newest first, with the ids so each message can be checked
      def index
        blocks = current_user.user_blocks.newest_first.includes(:blocked).to_a
        render json: {
          success: true,
          blocks: blocks.map(&:as_client_json),
          user_ids: blocks.map(&:blocked_id)
        }
      end

      # POST /blocks { user_id }
      def create
        user = current_organization.users.find(params.require(:user_id))
        return not_found unless user_visible?(user.id)

        block = current_user.user_blocks.find_or_create_by!(blocked: user)
        render json: { success: true, block: block.as_client_json }
      rescue ActiveRecord::RecordNotUnique
        # The same block from another tab at the same moment
        render json: { success: true, block: current_user.user_blocks.find_by!(blocked: user).as_client_json }
      end

      # DELETE /blocks/:user_id, whether or not they are still in the organization
      def destroy
        current_user.user_blocks.where(blocked_id: params[:user_id]).delete_all
        render json: { success: true }
      end
    end
  end
end
