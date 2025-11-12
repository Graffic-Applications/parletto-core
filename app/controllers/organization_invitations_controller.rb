class OrganizationInvitationsController < ApplicationController
  before_action :require_login, only: [ :create ]
  before_action :set_organization, only: [ :create ]
  before_action :require_organization_owner, only: [ :create ]

  def create
    @invitation = @organization.organization_invitations.build(invitation_params)
    @invitation.invited_by = current_user

    if @invitation.save
      OrganizationInvitationMailer.invitation_email(@invitation).deliver_now
      flash[:success] = "Invitation sent to #{@invitation.email}"
    else
      flash[:danger] = @invitation.errors.full_messages.join(", ")
    end

    redirect_to organization_path(@organization)
  end

  private

  def set_organization
    @organization = Organization.find(params[:organization_id])
  end

  def invitation_params
    params.require(:organization_invitation).permit(:email)
  end
end
