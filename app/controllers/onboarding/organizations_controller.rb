class Onboarding::OrganizationsController < ApplicationController
  before_action :require_login

  def index
    @organizations = current_user.organizations.includes(:organization_memberships)

    # If user has no organizations, redirect to create page
    if @organizations.empty?
      redirect_to onboarding_organizations_create_path
      nil
    end
  end

  def create
    @organization = Organization.new
    @organizations = current_user.organizations.includes(:organization_memberships)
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
      redirect_to chat_rooms_path
    else
      render :create
    end
  end

  private

  def organization_params
    params.require(:organization).permit(:name)
  end
end
