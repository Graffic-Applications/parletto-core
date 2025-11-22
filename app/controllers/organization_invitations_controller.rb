class OrganizationInvitationsController < ApplicationController
  before_action :require_login, only: [ :create ]
  before_action :set_organization, only: [ :create ]
  before_action :require_organization_owner, only: [ :create ]

  def create
    @invitation = @organization.organization_invitations.build(invitation_params)
    @invitation.invited_by = current_user

    if @invitation.save
      OrganizationInvitationMailer.invitation_email(@invitation).deliver_now
      respond_to do |format|
        format.html do
          flash[:success] = "Invitation sent to #{@invitation.email}"
          redirect_to organization_path(@organization)
        end
        format.json { render json: { success: true, invitation: @invitation, message: "Invitation sent to #{@invitation.email}" } }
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

  def invitation_params
    params.require(:organization_invitation).permit(:email)
  end
end
