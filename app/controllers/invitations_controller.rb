# The invitation email's link. GET shows the invitation for the browser's
# session: signed in with the invited email, one click accepts it; signed in
# as someone else, it says so; signed out, the visitor logs in (and comes back
# here) or signs up with the token. Accepting is a POST, so another site
# cannot make a signed-in visitor join an organization.
class InvitationsController < ApplicationController
  allow_unauthenticated_access only: %i[ show create ]
  # Joining another organization isn't held back by one requiring two-factor sign-in
  skip_before_action :require_two_factor_setup
  rate_limit to: 30, within: 3.minutes, only: :show, name: "invitation-show", with: -> { too_many_requests }
  rate_limit to: 10, within: 3.minutes, only: :create, name: "invitation-create", with: -> { too_many_requests }

  INVALID_MESSAGE = "This invitation is no longer valid".freeze

  before_action :set_invitation

  def show
    return invalid_invitation unless @invitation

    organization = @invitation.organization
    return already_member(organization) if logged_in? && current_user.member_of?(organization)
    return invalid_invitation unless active?

    # Logging in from the invitation page comes back here
    session[:return_to_after_authenticating] = invitation_path(params[:token]) unless logged_in?

    respond_to do |format|
      format.html { render html: "", layout: "react" }
      format.json do
        render json: {
          success: true,
          valid: true,
          already_member: false,
          logged_in: logged_in?,
          email_matches: logged_in? ? email_matches? : nil,
          invited_email: @invitation.email,
          current_email: current_user&.email,
          # Signed out: log in or sign up first (the email already said which)
          has_account: logged_in? ? nil : User.exists?(email: @invitation.email.downcase.strip),
          organization: organization_json(organization),
          signup_url: signup_path(invitation_token: params[:token])
        }.compact
      end
    end
  end

  def create
    return invalid_invitation unless @invitation
    return require_login unless logged_in?

    organization = @invitation.organization
    return already_member(organization) if current_user.member_of?(organization)
    return invalid_invitation unless active?
    return email_mismatch unless email_matches?
    return invalid_invitation unless @invitation.accept!(current_user)

    remember_current_organization(organization)
    session.delete(:last_channel_id) # The last channel belongs to the previous organization
    # The notification inbox's badge in the user's other tabs
    UserNotification.broadcast_changed(current_user)
    redirect_url = organization_organization_root_path(organization)
    message = "Welcome to #{organization.name}!"

    respond_to do |format|
      format.html do
        flash[:success] = message
        redirect_to redirect_url
      end
      format.json { render json: { success: true, organization: organization_json(organization), redirect_url: redirect_url, message: message } }
    end
  end

  private

  def set_invitation
    @invitation = OrganizationInvitation.find_by(token: params[:token].to_s) if params[:token].present?
  end

  def active?
    !@invitation.accepted? && !@invitation.expired?
  end

  def email_matches?
    @invitation.email.to_s.strip.casecmp?(current_user.email.to_s.strip)
  end

  def email_mismatch_message
    "This invitation is for #{@invitation.email}, but you're logged in as #{current_user.email}. " \
      "Log out and log in (or sign up) with #{@invitation.email} to join #{@invitation.organization.name}."
  end

  # A member opening the link just lands in the organization
  def already_member(organization)
    remember_current_organization(organization)
    redirect_url = organization_organization_root_path(organization)
    respond_to do |format|
      format.html { redirect_to redirect_url }
      format.json { render json: { success: true, valid: true, already_member: true, organization: organization_json(organization), redirect_url: redirect_url } }
    end
  end

  def email_mismatch
    respond_to do |format|
      format.html { redirect_to invitation_path(params[:token]), alert: email_mismatch_message }
      format.json { render json: { success: false, errors: [ email_mismatch_message ] }, status: :forbidden }
    end
  end

  # Accepted, expired and unknown invitations look the same
  def invalid_invitation
    respond_to do |format|
      format.html { render html: "", layout: "react", status: :not_found }
      format.json { render json: { success: false, valid: false, errors: [ INVALID_MESSAGE ] }, status: :not_found }
    end
  end

  def too_many_requests
    respond_to do |format|
      format.html { redirect_to login_path, alert: "Try again later." }
      format.json { render json: { success: false, errors: [ "Try again later." ] }, status: :too_many_requests }
    end
  end

  def organization_json(organization)
    { id: organization.id, name: organization.name }
  end
end
