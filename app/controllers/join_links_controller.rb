# Opening a shareable invite link (PCORE-231). GET shows who the link is for;
# joining is a POST, so another site cannot make a signed-in visitor join an
# organization. A signed-out visitor signs up (/signup?join_token=...) or logs
# in, and comes back here. Both actions are rate-limited like logging in, so
# tokens cannot be guessed quickly.
class JoinLinksController < ApplicationController
  allow_unauthenticated_access only: %i[ show create ]
  # Joining another organization isn't held back by one requiring two-factor sign-in (PCORE-276)
  skip_before_action :require_two_factor_setup
  rate_limit to: 30, within: 3.minutes, only: :show, name: "join-link-show", with: -> { too_many_requests }
  rate_limit to: 10, within: 3.minutes, only: :create, name: "join-link-create", with: -> { too_many_requests }

  before_action :set_join_link

  def show
    return invalid_link unless @join_link

    organization = @join_link.organization
    if logged_in? && current_user.member_of?(organization)
      remember_current_organization(organization)
      redirect_url = organization_organization_root_path(organization)
      respond_to do |format|
        format.html { redirect_to redirect_url }
        format.json { render json: { success: true, valid: true, already_member: true, organization: organization_json(organization), redirect_url: redirect_url } }
      end
      return
    end

    # Logging in from the join page comes back here
    session[:return_to_after_authenticating] = join_link_path(params[:token]) unless logged_in?

    respond_to do |format|
      format.html { render html: "", layout: "react" }
      format.json do
        render json: {
          success: true,
          valid: true,
          already_member: false,
          logged_in: logged_in?,
          organization: organization_json(organization),
          signup_url: signup_path(join_token: params[:token])
        }
      end
    end
  end

  def create
    return invalid_link unless @join_link
    return require_login unless logged_in?

    organization = @join_link.organization
    result = @join_link.join!(current_user)
    return invalid_link unless result

    remember_current_organization(organization)
    session.delete(:last_channel_id) # The last channel belongs to the previous organization
    redirect_url = organization_organization_root_path(organization)
    message = result == :joined ? "Welcome to #{organization.name}!" : "You're already a member of #{organization.name}."

    respond_to do |format|
      format.html do
        flash[:success] = message
        redirect_to redirect_url
      end
      format.json { render json: { success: true, joined: result == :joined, organization: organization_json(organization), redirect_url: redirect_url, message: message } }
    end
  end

  private

  def set_join_link
    @join_link = OrganizationJoinLink.find_usable(params[:token])
  end

  # Revoked, expired, used-up and unknown links look the same
  def invalid_link
    respond_to do |format|
      format.html { render html: "", layout: "react", status: :not_found }
      format.json { render json: { success: false, valid: false, errors: [ OrganizationJoinLink::INVALID_MESSAGE ] }, status: :not_found }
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
