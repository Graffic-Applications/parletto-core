class ApplicationController < ActionController::Base
  include ErrorHandler

  # Only allow modern browsers supporting webp images, web push, badges, import maps, CSS nesting, and CSS :has.
  allow_browser versions: :modern

  # Changes to the importmap will invalidate the etag for HTML responses
  stale_when_importmap_changes

  # Authentication helpers
  helper_method :current_user, :logged_in?, :current_organization, :onboarding_page?

  # Load channels for sidebar
  before_action :load_channels_for_sidebar, if: :logged_in?
  before_action :load_organizations_for_sidebar, if: :logged_in?
  before_action :set_current_organization, if: :logged_in?
  before_action :set_time_zone

  private

  def current_user
    @current_user ||= User.find(session[:user_id]) if session[:user_id]
  rescue ActiveRecord::RecordNotFound
    session[:user_id] = nil
  end

  def logged_in?
    !current_user.nil?
  end

  def log_in(user)
    session[:user_id] = user.id
    @current_user = user
  end

  def log_out
    session.delete(:user_id)
    session.delete(:current_organization_id)
    @current_user = nil
    @current_organization = nil
    flash[:success] = "You have been logged out."
  end

  def require_login
    unless logged_in?
      flash[:danger] = "Please log in to access this page."
      redirect_to login_path
    end
  end

  def current_organization
    @current_organization ||= Organization.find(session[:current_organization_id]) if session[:current_organization_id]
  rescue ActiveRecord::RecordNotFound
    session[:current_organization_id] = nil
  end

  def set_current_organization
    return unless logged_in?

    # If no current organization is set, try to set one
    if session[:current_organization_id].nil?
      first_organization = current_user.organizations.first
      if first_organization
        session[:current_organization_id] = first_organization.id
        @current_organization = first_organization
      end
    end

    # Verify the current organization is still valid for this user
    if session[:current_organization_id] && !current_user.member_of?(current_organization)
      session[:current_organization_id] = nil
      @current_organization = nil
      set_current_organization # Try again
    end
  end

  def require_organization
    unless current_organization
      flash[:info] = "Please set up your organization to continue."
      redirect_to onboarding_organizations_path
    end
  end

  def require_organization_membership
    unless current_organization && current_user.member_of?(current_organization)
      flash[:danger] = "You don't have access to this organization."
      redirect_to organizations_path
    end
  end

  def require_organization_owner
    unless current_organization && current_user.owner_of?(current_organization)
      flash[:danger] = "Only organization owners can perform this action."
      redirect_to organization_path(current_organization)
    end
  end

  def load_channels_for_sidebar
    if current_organization
      @channels = current_organization.channels.non_direct.order(:name)
      @recent_direct_messages = Channel
        .direct_messages
        .for_organization(current_organization)
        .joins(:channel_memberships)
        .where(channel_memberships: { user_id: current_user.id })
        .order(last_message_at: :desc)
        .limit(5)
    else
      @channels = []
      @recent_direct_messages = []
    end
  end

  def load_organizations_for_sidebar
    @user_organizations = current_user.organizations.includes(:organization_memberships, icon_attachment: :blob).order(:name)
    # Pre-generate icon URLs for organizations that have icons (batch optimized)
    @organization_icon_urls = {}
    # Filter organizations with attached icons first, then generate URLs
    @user_organizations.select { |org| org.icon.attached? }.each do |org|
      icon_url = PresignedUrlService.generate_for_organization_icon(organization: org)
      @organization_icon_urls[org.id] = icon_url&.dig(:url) if icon_url
    end

    # Pre-generate current user photo URL for avatar in sidebar
    if current_user.photo.attached?
      photo_url = PresignedUrlService.generate_for_user_photo(user: current_user)
      @current_user_photo_url = photo_url&.dig(:url)
    else
      @current_user_photo_url = nil
    end
  end

  def onboarding_page?
    controller_path.start_with?("onboarding/")
  end

  def set_time_zone
    timezone = cookies[:user_timezone]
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
