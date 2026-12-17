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

      user_session = Session.find_by(id: cookies.signed[:session_id])
      return nil unless user_session

      # Check if session is expired
      if user_session.expired?
        # Clean up expired session
        user_session.destroy
        cookies.delete(:session_id)
        # The sign-in page says why, whichever way the browser gets there
        session[:session_expired] = true
        return nil
      end

      # Update last seen timestamp (throttled to avoid excessive writes)
      user_session.touch_last_seen!
      user_session.user.touch_last_active!

      user_session
    end

    SESSION_EXPIRED_NOTICE = "You were signed out after #{Session::SESSION_EXPIRY_DURATION.inspect} " \
      "without using Parletto. Log in again."

    # The 30-day notice if this browser's session just expired, once
    def session_expired_notice
      SESSION_EXPIRED_NOTICE if session.delete(:session_expired)
    end

    def request_authentication
      respond_to do |format|
        format.html do
          # Only a page to come back to: the sign-in page's own API calls
          # would replace it with an API URL (PCORE-691)
          session[:return_to_after_authenticating] = request.url
          redirect_to new_session_path, notice: session_expired_notice
        end
        format.json { render json: { success: false, errors: [ "Please log in to access this page." ] }, status: :unauthorized }
      end
    end

    def after_authentication_url
      # The page that sent the visitor to log in, such as an invitation link
      return_to = session.delete(:return_to_after_authenticating)
      return return_to if return_to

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

      last_organization_url || root_url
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
      ).tap do |user_session|
        session.delete(:session_expired)
        Current.session = user_session
        cookies.signed.permanent[:session_id] = { value: user_session.id, httponly: true, same_site: :lax }
      end
    end

    def terminate_session
      Current.session&.destroy
      Current.session = nil
      cookies.delete(:session_id)
      AssetCookieService.delete_cookie(cookies)
    end
end
