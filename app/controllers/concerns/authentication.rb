module Authentication
  extend ActiveSupport::Concern

  included do
    before_action :require_authentication
    helper_method :authenticated?
  end

  class_methods do
    def allow_unauthenticated_access(**options)
      skip_before_action :require_authentication, **options
    end
  end

  private
    def authenticated?
      resume_session
    end

    def require_authentication
      resume_session || request_authentication
    end

    def resume_session
      Current.session ||= find_session_by_cookie
    end

    def find_session_by_cookie
      return nil unless cookies.signed[:session_id]

      session = Session.find_by(id: cookies.signed[:session_id])
      return nil unless session

      # Check if session is expired
      if session.expired?
        # Clean up expired session
        session.destroy
        cookies.delete(:session_id)
        return nil
      end

      # Update last seen timestamp (throttled to avoid excessive writes)
      session.touch_last_seen!
      session.user.touch_last_active!

      session
    end

    def request_authentication
      session[:return_to_after_authenticating] = request.url
      respond_to do |format|
        format.html { redirect_to new_session_path }
        format.json { render json: { success: false, errors: [ "Please log in to access this page." ] }, status: :unauthorized }
      end
    end

    def after_authentication_url
      # Check if user has pending invitations - redirect to onboarding if so
      if Current.user
        pending_invitations = Organization.joins(:organization_invitations)
                                        .where(organization_invitations: {
                                          email: Current.user.email,
                                          accepted_at: nil
                                        })
                                        .where("organization_invitations.expires_at > ?", Time.current)
                                        .exists?

        if pending_invitations
          return onboarding_organizations_path
        end
      end

      session.delete(:return_to_after_authenticating) || last_organization_url || root_url
    end

    # Reopen the organization the user was last in, if they're still a member
    def last_organization_url
      last_organization = Current.user&.last_organization
      organization_organization_root_url(last_organization) if last_organization && Current.user.member_of?(last_organization)
    end

    def start_new_session_for(user)
      user.sessions.create!(
        user_agent: request.user_agent,
        ip_address: request.remote_ip,
        last_seen_at: Time.current
      ).tap do |session|
        Current.session = session
        cookies.signed.permanent[:session_id] = { value: session.id, httponly: true, same_site: :lax }
      end
    end

    def terminate_session
      Current.session&.destroy
      Current.session = nil
      cookies.delete(:session_id)
      AssetCookieService.delete_cookie(cookies)
    end
end
