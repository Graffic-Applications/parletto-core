class OrganizationInvitationsController < ApplicationController
  include InvitationDelivery

  before_action :require_login, only: [ :create ]
  before_action :set_organization, only: [ :create ]
  before_action :require_owner_access, only: [ :create ]

  def create
    Rails.logger.info do
      roles = OrganizationMembership.where(user: current_user).pluck(:organization_id, :role)
      "[OrgInvitations] current_user_id=#{current_user&.id} roles=#{roles.inspect}"
    end

    # Ensure only organization owners can create invitations
    unless OrganizationMembership.exists?(organization: @organization, user: current_user, role: "owner")
      respond_to do |format|
        format.html do
          flash[:danger] = "Only organization owners can perform this action."
          redirect_to organization_path(@organization)
        end
        format.json do
          render json: {
            success: false,
            errors: [ "Only organization owners can perform this action." ]
          }, status: :forbidden
        end
      end
      return
    end

    @invitation = @organization.organization_invitations.build(invitation_params)
    @invitation.invited_by = current_user
    check_membership_policy_for_invitation!(@organization, @invitation.email)

    if @invitation.save
      record_invitation_event(@invitation)
      email_sent = deliver_invitation(@invitation)
      message = email_sent ? "Invitation sent to #{@invitation.email}" : invitation_not_emailed_message(@invitation)
      respond_to do |format|
        format.html do
          flash[:success] = message
          redirect_to organization_path(@organization)
        end
        format.json { render json: { success: true, email_sent: email_sent, invitation: @invitation, message: message } }
      end
    else
      respond_to do |format|
        format.html do
          flash[:danger] = @invitation.errors.full_messages.join(", ")
          redirect_to organization_path(@organization)
        end
        format.json { render json: { success: false, errors: @invitation.errors.full_messages }, status: :unprocessable_entity }
      end
    end
  end

  private

  def set_organization
    @organization = Organization.find(params[:organization_id])
  end

  def require_owner_access
    unless OrganizationMembership.exists?(organization: @organization, user: current_user, role: "owner")
      respond_to do |format|
        format.html do
          flash[:danger] = "Only organization owners can perform this action."
          redirect_to organization_path(@organization)
        end
        format.json do
          render json: {
            success: false,
            errors: [ "Only organization owners can perform this action." ]
          }, status: :forbidden
        end
      end
      nil
    end
  end

  def invitation_params
    # The role is validated against OrganizationInvitation::ROLES
    params.require(:organization_invitation).permit(:email, channel_ids: [])
      .merge(role: params.dig(:organization_invitation, :role).to_s)
  end
end
