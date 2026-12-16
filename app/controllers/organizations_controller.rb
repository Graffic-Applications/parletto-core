class OrganizationsController < ApplicationController
  before_action :require_login
  # Starting or switching to another organization
  skip_before_action :require_two_factor_setup, only: [ :new, :create, :switch ]
  before_action :require_organization_creation_allowed, only: [ :create ]
  before_action :set_organization, only: [ :show ]
  before_action :set_member_organization, only: [ :switch ]
  before_action :require_organization_membership, only: [ :show ]

  def new
    @organization = Organization.new

    respond_to do |format|
      format.html { head :not_acceptable } # HTML rendering handled by React
      format.json { render json: @organization }
    end
  end

  def create
    @organization = Organization.new(organization_params)

    if @organization.save
      # Make the creator an owner
      @organization.organization_memberships.create!(user: current_user, role: "owner")
      WelcomeMessages.post_organization_created(user: current_user, organization: @organization)

      # Set as current organization
      session[:current_organization_id] = @organization.id
      @current_organization = @organization

      respond_to do |format|
        format.html { redirect_to channels_path, notice: "Organization '#{@organization.name}' created successfully!" }
        format.json { render json: { success: true, organization: @organization } }
      end
    else
      respond_to do |format|
        format.html { head :unprocessable_entity } # HTML rendering handled by React
        format.json { render_error(errors: @organization.errors.full_messages) }
      end
    end
  end

  def show
    # Redirect to the new organization settings
    respond_to do |format|
      format.html { redirect_to organization_organization_settings_path(@organization) }
      format.json { render json: { success: true, redirect_url: organization_organization_settings_path(@organization) } }
    end
  end

  def switch
    remember_current_organization(@organization)
    flash[:success] = "Switched to #{@organization.name}"

    respond_to do |format|
      format.html { redirect_to switched_path }
      format.json { render json: { success: true, organization: @organization } }
    end
  end

  private

  # The channel or DM last opened in the organization, else its home (PCORE-619)
  def switched_path
    last_channel = current_user.organization_membership_for(@organization)&.remembered_channel
    last_channel ? organization_organization_channel_path(@organization, last_channel) : channels_path
  end

  def set_organization
    @organization = Organization.find(params[:id])
  end

  # Organizations the user doesn't belong to are not found, so their details
  # aren't returned and their existence isn't confirmed
  def set_member_organization
    @organization = current_user.organizations.find(params[:id])
  end

  def organization_params
    params.require(:organization).permit(:name)
  end
end
