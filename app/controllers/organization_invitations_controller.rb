class OrganizationInvitationsController < ApplicationController
  before_action :require_login
  before_action :set_organization, only: [ :create ]
  before_action :require_organization_owner, only: [ :create ]
  before_action :set_invitation, only: [ :show, :accept ]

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

  def show
    if @invitation.accepted?
      flash[:info] = "This invitation has already been accepted."
      redirect_to login_path
    elsif @invitation.expired?
      flash[:danger] = "This invitation has expired."
      redirect_to login_path
    end

    @user = User.new
  end

  def accept
    if @invitation.accepted?
      flash[:info] = "This invitation has already been accepted."
      redirect_to login_path
    elsif @invitation.expired?
      flash[:danger] = "This invitation has expired."
      redirect_to login_path
    end

    if logged_in?
      # User is already logged in
      if @invitation.accept!(current_user)
        flash[:success] = "You have joined #{@invitation.organization.name}!"
        redirect_to chat_rooms_path
      else
        flash[:danger] = "Unable to join organization. You may already be a member."
        redirect_to organizations_path
      end
    else
      # User needs to sign up or log in
      redirect_to new_user_path(invitation_token: @invitation.token)
    end
  end

  private

  def set_organization
    @organization = Organization.find(params[:organization_id])
  end

  def set_invitation
    @invitation = OrganizationInvitation.find_by!(token: params[:token])
  end

  def invitation_params
    params.require(:organization_invitation).permit(:email)
  end
end
