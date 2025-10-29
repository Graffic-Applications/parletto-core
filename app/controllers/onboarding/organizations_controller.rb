class Onboarding::OrganizationsController < ApplicationController
  before_action :require_login

  def index
    @organizations = current_user.organizations.includes(:organization_memberships)
    @invited_organizations = Organization.joins(:organization_invitations)
                                       .where(organization_invitations: { 
                                         email: current_user.email, 
                                         accepted_at: nil 
                                       })
                                       .where("organization_invitations.expires_at > ?", Time.current)
                                       .includes(:organization_invitations)

    # If user has no organizations and no invitations, redirect to create page
    if @organizations.empty? && @invited_organizations.empty?
      redirect_to onboarding_organizations_create_path
      nil
    end
  end

  def create
    @organization = Organization.new
    @organizations = current_user.organizations.includes(:organization_memberships)
    @invited_organizations = Organization.joins(:organization_invitations)
                                       .where(organization_invitations: { 
                                         email: current_user.email, 
                                         accepted_at: nil 
                                       })
                                       .where("organization_invitations.expires_at > ?", Time.current)
                                       .includes(:organization_invitations)
  end

  def accept_invitation
    invitation = OrganizationInvitation.find_by(
      organization_id: params[:id],
      email: current_user.email,
      accepted_at: nil
    )

    if invitation && !invitation.expired?
      if invitation.accept!(current_user)
        # Set as current organization
        session[:current_organization_id] = invitation.organization.id
        @current_organization = invitation.organization

        flash[:success] = "Welcome to #{invitation.organization.name}!"
        redirect_to channels_path
      else
        flash[:danger] = "Unable to join organization. You may already be a member."
        redirect_to onboarding_organizations_path
      end
    else
      flash[:danger] = "Invalid or expired invitation."
      redirect_to onboarding_organizations_path
    end
  end

  def create_organization
    @organization = Organization.new(organization_params)
    @organizations = current_user.organizations.includes(:organization_memberships)

    if @organization.save
      # Make the creator an owner
      @organization.organization_memberships.create!(user: current_user, role: "owner")

      # Set as current organization
      session[:current_organization_id] = @organization.id
      @current_organization = @organization

      flash[:success] = "Welcome to #{@organization.name}! You're all set up."
      redirect_to channels_path
    else
      render :create
    end
  end

  private

  def organization_params
    params.require(:organization).permit(:name)
  end
end
