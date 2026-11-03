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

  # Load channels for sidebar
  before_action :load_channels_for_sidebar, if: :logged_in?
  before_action :load_organizations_for_sidebar, if: :logged_in?
  before_action :set_current_organization, if: :logged_in?
  # Organizations that require two-factor sign-in (PCORE-276): a member
  # without it gets only the setup page. Bots have no session, so they pass.
  before_action :require_two_factor_setup, if: :logged_in?
  before_action :set_time_zone

  private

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

  def current_organization
    @current_organization ||= Organization.find(session[:current_organization_id]) if session[:current_organization_id]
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
  def require_organization_creation_allowed
    return if SignupPolicy.can_create_organization?(current_user)

    respond_to do |format|
      format.html do
        flash[:danger] = SignupPolicy::ORGANIZATION_CREATION_CLOSED_MESSAGE
        redirect_to onboarding_organizations_path
      end
      format.json { render json: { success: false, errors: [ SignupPolicy::ORGANIZATION_CREATION_CLOSED_MESSAGE ] }, status: :forbidden }
    end
  end

  def load_channels_for_sidebar
    if current_organization
      # Use subquery to ensure fresh data and avoid caching issues
      member_channel_ids = current_user.channel_memberships.select(:channel_id)
      @channels = current_organization.channels
        .non_direct
        .active
        .where(id: member_channel_ids)
        .includes(:channel_memberships)
        .order(:name)
      @recent_direct_messages = Channel
        .direct_messages
        .for_organization(current_organization)
        .active
        .where(id: member_channel_ids)
        .includes(:channel_memberships)
        .order(last_message_at: :desc)
        .limit(5)

      # Build a hash of channel_id => unread_count for efficient lookup in views
      # Collect channel IDs from both collections before querying
      channel_ids = @channels.map(&:id) + @recent_direct_messages.map(&:id)
      @channel_unread_counts = current_user.channel_memberships
        .where(channel_id: channel_ids)
        .index_by(&:channel_id)
        .transform_values(&:unread_count)
    else
      @channels = []
      @recent_direct_messages = []
      @channel_unread_counts = {}
    end
  end

  def load_organizations_for_sidebar
    @user_organizations = current_user.organizations.includes(:organization_memberships, icon_attachment: :blob).order(:name)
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
