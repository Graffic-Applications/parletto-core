class Onboarding::OrganizationsController < ApplicationController
  before_action :require_login
  # Other organizations aren't held back by one requiring two-factor sign-in
  skip_before_action :require_two_factor_setup
  before_action :require_organization_creation_allowed, only: [ :create_organization ]

  def index
    @organizations = current_user.organizations.includes(:organization_memberships).order(:name)
    user_organization_ids = @organizations.pluck(:id)

    @invited_organizations = Organization.joins(:organization_invitations)
                                       .where(organization_invitations: {
                                         email: current_user.email,
                                         accepted_at: nil
                                       })
                                       .where("organization_invitations.expires_at > ?", Time.current)
                                       .includes(:organization_invitations, :organization_memberships)

    # If user has no organizations and no invitations, redirect to create page
    if @organizations.empty? && @invited_organizations.empty?
      respond_to do |format|
        format.html { redirect_to onboarding_organizations_create_path }
        format.json { render json: { success: true, redirect_url: onboarding_organizations_create_path } }
      end
    else
      respond_to do |format|
        format.html { render html: "", layout: "react" }
        format.json do
          render json: {
            success: true,
            organizations: @organizations.map { |o| invited_organization_json(o, user_organization_ids) },
            invited_organizations: @invited_organizations.map { |o| invited_organization_json(o, user_organization_ids) }
          }
        end
      end
    end
  end

  def create
    @organization = Organization.new
    @organizations = current_user.organizations.includes(:organization_memberships)
    user_organization_ids = @organizations.pluck(:id)

    @invited_organizations = Organization.joins(:organization_invitations)
                                       .where(organization_invitations: {
                                         email: current_user.email,
                                         accepted_at: nil
                                       })
                                       .where("organization_invitations.expires_at > ?", Time.current)
                                       .includes(:organization_invitations, :organization_memberships)

    respond_to do |format|
      format.html { render html: "", layout: "react" }
      format.json do
        render json: {
          invited_organizations: @invited_organizations.map { |o| invited_organization_json(o, user_organization_ids) }
        }
      end
    end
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
        remember_current_organization(invitation.organization)
        # The notification inbox's badge in the user's other tabs
        UserNotification.broadcast_changed(current_user)

        respond_to do |format|
          format.html do
            flash[:success] = "Welcome to #{invitation.organization.name}!"
            redirect_to channels_path
          end
          format.json { render json: { success: true, organization: invitation.organization, redirect_url: channels_path, message: "Welcome to #{invitation.organization.name}!" } }
        end
      else
        respond_to do |format|
          format.html do
            flash[:danger] = "Unable to join organization. You may already be a member."
            redirect_to onboarding_organizations_path
          end
          format.json { render json: { success: false, errors: [ "Unable to join organization. You may already be a member." ] }, status: :unprocessable_entity }
        end
      end
    else
      respond_to do |format|
        format.html do
          flash[:danger] = "Invalid or expired invitation."
          redirect_to onboarding_organizations_path
        end
        format.json { render json: { success: false, errors: [ "Invalid or expired invitation." ] }, status: :unprocessable_entity }
      end
    end
  end

  def create_organization
    @organization = Organization.new(organization_params)
    @organizations = current_user.organizations.includes(:organization_memberships)

    if @organization.save
      # Make the creator an owner
      @organization.organization_memberships.create!(user: current_user, role: "owner")
      WelcomeMessages.post_organization_created(user: current_user, organization: @organization)

      # Set as current organization
      remember_current_organization(@organization)

      respond_to do |format|
        format.html do
          flash[:success] = "Welcome to #{@organization.name}! You're all set up."
          redirect_to channels_path
        end
        format.json do
          render json: {
            success: true,
            organization: {
              id: @organization.id,
              name: @organization.name,
              icon_url: @organization.icon.attached? ? PresignedUrlService.generate_for_organization_icon(organization: @organization)&.dig(:url) : nil,
              created_at: @organization.created_at.iso8601,
              updated_at: @organization.updated_at.iso8601
            },
            redirect_url: channels_path,
            message: "Welcome to #{@organization.name}! You're all set up."
          }
        end
      end
    else
      respond_to do |format|
        format.html { render html: "", layout: "react" }
        format.json { render json: { success: false, errors: @organization.errors.full_messages }, status: :unprocessable_entity }
      end
    end
  end

  private

  def organization_params
    params.require(:organization).permit(:name)
  end

  def invited_organization_json(organization, user_organization_ids = [])
    {
      id: organization.id,
      name: organization.name,
      member_count: organization.organization_memberships.size,
      is_member: user_organization_ids.include?(organization.id),
      created_at: organization.created_at.iso8601,
      updated_at: organization.updated_at.iso8601
    }
  end
end
