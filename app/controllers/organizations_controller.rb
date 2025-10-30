class OrganizationsController < ApplicationController
  before_action :require_login
  before_action :set_organization, only: [ :show, :switch ]
  before_action :require_organization_membership, only: [ :show ]

  def index
    @organizations = current_user.organizations.includes(:organization_memberships)

    # If user has no organizations, redirect to onboarding create
    if @organizations.empty?
      redirect_to onboarding_organizations_create_path
      return
    end

    respond_to do |format|
      format.html { render layout: false }
      format.json { render json: @organizations }
    end
  end

  def new
    @organization = Organization.new

    respond_to do |format|
      format.html { render layout: false }
      format.json { render json: @organization }
    end
  end

  def create
    @organization = Organization.new(organization_params)

    if @organization.save
      # Make the creator an owner
      @organization.organization_memberships.create!(user: current_user, role: "owner")

      # Set as current organization
      session[:current_organization_id] = @organization.id
      session.delete(:last_channel_id) # Clear last channel when creating new organization
      @current_organization = @organization

      respond_to do |format|
        format.html { redirect_to channels_path, notice: "Organization '#{@organization.name}' created successfully!" }
        format.json { render json: { success: true, organization: @organization } }
      end
    else
      respond_to do |format|
        format.html { render :new, layout: false }
        format.json { render json: { success: false, errors: @organization.errors.full_messages } }
      end
    end
  end

  def show
    # Redirect to the new organization settings
    redirect_to organization_organization_settings_path(@organization)
  end

  def switch
    if current_user.member_of?(@organization)
      session[:current_organization_id] = @organization.id
      session.delete(:last_channel_id) # Clear last channel when switching organizations
      @current_organization = @organization
      flash[:success] = "Switched to #{@organization.name}"
    else
      flash[:danger] = "You don't have access to this organization."
    end

    respond_to do |format|
      format.html { redirect_to channels_path }
      format.json { render json: { success: true, organization: @organization } }
    end
  end

  private

  def set_organization
    @organization = Organization.find(params[:id])
  end

  def organization_params
    params.require(:organization).permit(:name)
  end
end
