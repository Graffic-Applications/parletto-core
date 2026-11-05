module Api
  module V1
    # User groups of the current organization (PCORE-223). Every member can
    # list them (the composer suggests them); only owners, shown as admins,
    # create, edit and delete them. A guest lists them too, but sees only the
    # members they share a channel with (PCORE-267); an @group in their
    # message reaches only members of that channel anyway. A bot token
    # (PCORE-367) lists them as a member does; the writes stay out of its
    # BOT_ACTIONS.
    class UserGroupsController < BaseController
      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :forbid_guests, only: [ :create, :update, :destroy ]
      before_action :require_owner, only: [ :create, :update, :destroy ]
      before_action :set_user_group, only: [ :update, :destroy ]

      def index
        groups = current_organization.user_groups.includes(:user_group_memberships).order(:handle)
        render json: { success: true, user_groups: groups.map { |group| group_json(group) } }
      end

      # POST with user_group: { handle, name, member_ids }
      def create
        group = current_organization.user_groups.build(user_group_params.except(:member_ids))
        save(group, status: :created)
      end

      # PATCH with any of handle, name and member_ids (the whole member list)
      def update
        @user_group.assign_attributes(user_group_params.except(:member_ids))
        save(@user_group)
      end

      def destroy
        @user_group.destroy!
        render json: { success: true }
      end

      private

      def save(group, status: :ok)
        member_ids = user_group_params[:member_ids]
        UserGroup.transaction do
          group.save!
          group.member_ids = member_ids unless member_ids.nil?
        end
        render json: { success: true, user_group: group_json(group.reload) }, status: status
      end

      def require_owner
        return if current_user.owner_of?(current_organization)

        render json: { success: false, errors: [ "Only organization admins can manage user groups" ] }, status: :forbidden
      end

      def set_user_group
        @user_group = current_organization.user_groups.find(params[:id])
      end

      def user_group_params
        params.fetch(:user_group, {}).permit(:handle, :name, member_ids: [])
      end

      def group_json(group)
        member_ids = group.user_group_memberships.map(&:user_id).select { |id| user_visible?(id) }.sort
        {
          id: group.id,
          handle: group.handle,
          name: group.name,
          member_ids: member_ids,
          member_count: member_ids.size
        }
      end
    end
  end
end
