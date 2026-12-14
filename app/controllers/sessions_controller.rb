class SessionsController < ApplicationController
  allow_unauthenticated_access only: %i[ new create ]
  # Logging out works in an organization that requires two-factor sign-in
  skip_before_action :require_two_factor_setup
  rate_limit to: 10, within: 3.minutes, only: :create, with: -> { rate_limited }
  # Also per account, so guesses spread over many addresses still stop
  rate_limit to: 10, within: 3.minutes, only: :create, name: "account",
    by: -> { login_email }, if: -> { login_email.present? }, with: -> { rate_limited }

  def new
    # A fresh instance has nobody to log in as, so start at sign-up.
    return redirect_to signup_path if User.none?

    # Already signed in, say from an older invitation email's "Log in" link:
    # go where logging in would have gone, the invitations if any are pending
    return redirect_to after_authentication_url if authenticated?

    # The web app sends a device signed out elsewhere here, and one whose
    # session expired after 30 idle days. Redirect so a reload doesn't
    # repeat the notice.
    if params[:signed_out].present?
      return redirect_to login_path, notice: session_expired_notice || "You were signed out of this device."
    end

    render html: "", layout: "react"
  end

  def create
    # Clear any existing session before attempting authentication
    if Current.session
      Current.session = nil
      cookies.delete(:session_id)
    end
    session.delete(:two_factor_user_id)
    session.delete(:two_factor_started_at)

    login_params = params.require(:session).permit(:email, :password)
    user = User.authenticate_by(login_params)
    if user&.two_factor_enabled?
      # The password was right; the session waits for a code
      session[:two_factor_user_id] = user.id
      session[:two_factor_started_at] = Time.current.to_i
      respond_to do |format|
        format.html { redirect_to new_two_factor_session_path }
        format.json { render json: { success: true, two_factor_required: true, redirect_url: new_two_factor_session_path } }
      end
    elsif user
      start_new_session_for user
      respond_to do |format|
        format.html { redirect_to after_authentication_url }
        format.json { render json: { success: true, redirect_url: after_authentication_url } }
      end
    else
      respond_to do |format|
        format.html { redirect_to new_session_path, alert: "Try another email address or password." }
        format.json { render json: { success: false, errors: [ "Try another email address or password." ] }, status: :unauthorized }
      end
    end
  end

  def destroy
    terminate_session
    respond_to do |format|
      format.html { redirect_to new_session_path, status: :see_other }
      format.json { render json: { success: true, redirect_url: new_session_path } }
    end
  end

  private
    # Normalized like User#email, so "Ann@Example.com " and "ann@example.com"
    # share one count. Unknown addresses count too, so the answer never says
    # whether an account exists.
    def login_email
      login_params = params[:session]
      login_params.is_a?(ActionController::Parameters) ? login_params[:email].to_s.strip.downcase : ""
    end

    def rate_limited
      respond_to do |format|
        format.html { redirect_to new_session_path, alert: "Try again later." }
        format.json { render json: { success: false, errors: [ "Try again later." ] }, status: :too_many_requests }
      end
    end
end
