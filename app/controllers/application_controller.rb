class ApplicationController < ActionController::Base
  include Authentication
  include ErrorHandler

  # Browser floor matches what the built assets need: Tailwind v4's documented
  # minimums (@property, color-mix, oklch) and Vite's default build target
  # (safari16.4 / chrome111). Rails' :modern (Safari 17.2) locked out iOS 16-17.1.
  allow_browser versions: { safari: 16.4, chrome: 111, firefox: 128, opera: 97, ie: false }

  TWO_FACTOR_REQUIRED_MESSAGE = "This organization requires two-factor sign-in. Set it up to continue.".freeze

  # Authentication helpers
  helper_method :current_user, :logged_in?, :current_organization, :onboarding_page?

  before_action :set_current_organization, if: :logged_in?
  # Organizations that require two-factor sign-in: a member
  # without it gets only the setup page. Bots have no session, so they pass.
  before_action :require_two_factor_setup, if: :logged_in?
  before_action :set_time_zone
  # Adding fifty people to a channel sends its members one refetch
  around_action :batch_membership_broadcasts


  private

  def batch_membership_broadcasts(&action)
    MembershipBroadcast.batch(&action)
  end

  def current_user
    resume_session unless Current.session
    Current.user
  end

  def logged_in?
    resume_session unless Current.session
    Current.user.present?
  end

  def require_login
    unless logged_in?
      respond_to do |format|
        format.html do
          flash[:danger] = "Please log in to access this page."
          redirect_to login_path
        end
        format.json { render json: { success: false, errors: [ "Please log in to access this page." ] }, status: :unauthorized }
      end
    end
  end

  # The tab's organization (set_current_organization) answers even when the
  # session has none: an app opened offline sends its requests before any
  # page load sets it again (PCORE-892)
  def current_organization
    return @current_organization if @current_organization

    @current_organization = Organization.find(session[:current_organization_id]) if session[:current_organization_id]
  rescue ActiveRecord::RecordNotFound
    session[:current_organization_id] = nil
  end

  def set_current_organization
    return unless logged_in?

    # Check if organization_id is in URL params (for organization-scoped routes)
    if params[:organization_id].present?
      org_id = params[:organization_id].to_i
      begin
        org = Organization.find(org_id)
        # Validate user has access to this organization
        if current_user.member_of?(org)
          remember_current_organization(org)
          return
        end
      rescue ActiveRecord::RecordNotFound
        # Organization doesn't exist, continue with normal flow
      end
    end

    # The tab's own organization, from its URL. Only for this request: the
    # session is shared by every tab of the browser, so writing it here would
    # move the other tabs' requests to this organization (PCORE-610).
    if (organization = tab_organization)
      @current_organization = organization
      return
    end

    # If no current organization is set, reopen the last one the user was in
    # (if they're still a member), otherwise fall back to their first organization
    if session[:current_organization_id].nil?
      last_organization = current_user.last_organization
      fallback_organization = if last_organization && current_user.member_of?(last_organization)
        last_organization
      else
        current_user.organizations.first
      end
      if fallback_organization
        session[:current_organization_id] = fallback_organization.id
        @current_organization = fallback_organization
      end
    end

    # Verify the current organization is still valid for this user
    if session[:current_organization_id] && !current_user.member_of?(current_organization)
      session[:current_organization_id] = nil
      @current_organization = nil
      set_current_organization # Try again
    end
  end

  # Switch the current organization and persist the choice on the user so it
  # survives logout (the session is wiped on logout)
  def remember_current_organization(organization)
    session[:current_organization_id] = organization.id
    @current_organization = organization
    current_user.update_column(:last_organization_id, organization.id) unless current_user.last_organization_id == organization.id
  end

  # Sent by the React app with every request, see tabOrganization.ts. An
  # organization the user isn't in is ignored, so the session's applies.
  def tab_organization
    id = request.headers["X-Parletto-Organization-Id"]
    current_user.organizations.find_by(id: id) if id.present?
  end

  # A channel the user can open, but in another of their organizations than
  # the current one: a link or notification from another tab or device
  def channel_in_other_organization(id)
    channel = Channel.not_deleted.where.not(organization_id: current_organization&.id).find_by(id: id)
    channel if channel && current_user.member_of?(channel.organization) && channel.visible_to?(current_user)
  end

  def require_organization
    unless current_organization
      respond_to do |format|
        format.html do
          flash[:info] = "Please set up your organization to continue."
          redirect_to onboarding_organizations_path
        end
        format.json { render json: { success: false, errors: [ "Please set up your organization to continue." ] }, status: :unprocessable_entity }
      end
    end
  end

  # Pages go to the setup page and come back afterwards; everything else,
  # /api/v1 included, is a 403 the React API client follows to the same page.
  # Controllers for the account itself (settings, setup, logout, the user's
  # own data, other organizations) skip this.
  def require_two_factor_setup
    organization = current_organization
    return unless organization && current_user.two_factor_missing_for?(organization)

    if request.format.html?
      return_to = request.fullpath if request.get?
      redirect_to organization_two_factor_required_path(organization, return_to: return_to)
    else
      render json: {
        success: false,
        code: "two_factor_required",
        errors: [ TWO_FACTOR_REQUIRED_MESSAGE ],
        redirect_url: organization_two_factor_required_path(organization)
      }, status: :forbidden
    end
  end

  def require_organization_membership
    unless current_organization && current_user.member_of?(current_organization)
      respond_to do |format|
        format.html do
          flash[:danger] = "You don't have access to this organization."
          redirect_to root_path
        end
        format.json { render json: { success: false, errors: [ "You don't have access to this organization." ] }, status: :forbidden }
      end
    end
  end

  def require_organization_owner
    unless current_organization && current_user.owner_of?(current_organization)
      respond_to do |format|
        format.html do
          flash[:danger] = "Only organization owners can perform this action."
          redirect_to organization_path(current_organization)
        end
        format.json { render json: { success: false, errors: [ "Only organization owners can perform this action." ] }, status: :forbidden }
      end
      nil
    end
  end

  # With PARLETTO_SIGNUP=invite_only, only owners and the first account create organizations
  # The instance's sign-up mode, then a host's MembershipPolicy (PCORE-702)
  def require_organization_creation_allowed
    unless SignupPolicy.can_create_organization?(current_user)
      return organization_creation_denied(SignupPolicy::ORGANIZATION_CREATION_CLOSED_MESSAGE)
    end

    decision = MembershipPolicy.can_create_organization?(current_user)
    organization_creation_denied(decision.reason, code: MembershipPolicy::Denied::CODE) if decision.denied?
  end

  def organization_creation_denied(message, code: nil)
    respond_to do |format|
      format.html do
        flash[:danger] = message
        redirect_to onboarding_organizations_path
      end
      format.json { render json: { success: false, error: (message if code), errors: [ message ], code: code }.compact, status: :forbidden }
    end
  end

  def onboarding_page?
    controller_path.start_with?("onboarding/")
  end

  def set_time_zone
    timezone = cookies[:user_timezone] || cookies["user_timezone"]
    if timezone.present?
      begin
        Time.zone = timezone
      rescue ArgumentError => e
        # Invalid timezone, fall back to UTC
        Rails.logger.warn("Invalid timezone '#{timezone}': #{e.message}. Falling back to UTC.")
        Time.zone = "UTC"
      end
    else
      # Default to UTC if no timezone cookie is set
      Time.zone = "UTC"
    end
  end
end
