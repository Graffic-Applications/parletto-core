class OrganizationSettingsController < ApplicationController
  before_action :require_login
  before_action :set_organization
  before_action :require_organization_membership
  before_action :require_owner_access, only: [ :server_settings, :update_server_settings, :members, :invite_member, :remove_member, :update_member_role ]

  def index
    redirect_to organization_organization_settings_server_path(@organization)
  end

  def server_settings
    # Load organization settings data
  end

  def update_server_settings
    if @organization.update(organization_params)
      flash[:notice] = "Organization settings updated successfully!"
      redirect_to organization_organization_settings_server_path(@organization)
    else
      flash[:alert] = "Failed to update organization settings."
      render :server_settings
    end
  end

  def members
    @members = @organization.users.includes(:organization_memberships)
    @pending_invitations = @organization.pending_invitations.includes(:invited_by)
  end

  def invite_member
    invitation = @organization.organization_invitations.build(invitation_params)
    invitation.invited_by = current_user

    if invitation.save
      OrganizationInvitationMailer.invitation_email(invitation).deliver_now
      flash[:notice] = "Invitation sent to #{invitation.email}!"
    else
      flash[:alert] = "Failed to send invitation: #{invitation.errors.full_messages.join(', ')}"
    end

    redirect_to organization_organization_settings_members_path(@organization)
  end

  def remove_member
    user = User.find(params[:user_id])
    membership = user.organization_membership_for(@organization)

    if membership && membership.destroy
      flash[:notice] = "#{user.name} has been removed from the organization."
    else
      flash[:alert] = "Failed to remove member."
    end

    redirect_to organization_organization_settings_members_path(@organization)
  end

  def update_member_role
    user = User.find(params[:user_id])
    membership = user.organization_membership_for(@organization)

    if membership && membership.update(role: params[:role])
      flash[:notice] = "#{user.name}'s role has been updated to #{params[:role]}."
    else
      flash[:alert] = "Failed to update member role."
    end

    redirect_to organization_organization_settings_members_path(@organization)
  end

  private

  def set_organization
    @organization = Organization.find(params[:organization_id])
  end

  def require_owner_access
    unless current_user.owner_of?(@organization)
      flash[:alert] = "You don't have permission to access this page."
      redirect_to channels_path
    end
  end

  def organization_params
    params.require(:organization).permit(:name, :description)
  end

  def invitation_params
    params.require(:organization_invitation).permit(:email)
  end
end
