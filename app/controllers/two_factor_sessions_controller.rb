# The second step of signing in for members with two-factor sign-in on
# (PCORE-271). SessionsController#create checks the password and leaves the
# user's id in the Rails session; the real session is only created here,
# after a current code from their authenticator app or an unused recovery code.
class TwoFactorSessionsController < ApplicationController
  PENDING_FOR = 10.minutes

  allow_unauthenticated_access only: %i[ new create ]
  rate_limit to: 10, within: 3.minutes, only: :create, with: -> { rate_limited }
  # Also per account, so guesses spread over many addresses still stop
  rate_limit to: 10, within: 3.minutes, only: :create, name: "user",
    by: -> { session[:two_factor_user_id] }, if: -> { session[:two_factor_user_id] }, with: -> { rate_limited }

  def new
    return redirect_to new_session_path unless pending_user

    render html: "", layout: "react"
  end

  def create
    user = pending_user
    unless user
      return respond_to do |format|
        format.html { redirect_to new_session_path, alert: "Sign in again." }
        format.json { render json: { success: false, errors: [ "Sign in again." ], redirect_url: new_session_path }, status: :unauthorized }
      end
    end

    if user.verify_two_factor!(params[:otp_code])
      clear_pending_two_factor
      start_new_session_for user
      respond_to do |format|
        format.html { redirect_to after_authentication_url }
        format.json { render json: { success: true, redirect_url: after_authentication_url } }
      end
    else
      respond_to do |format|
        format.html { redirect_to new_two_factor_session_path, alert: "That code didn't work. Try again." }
        format.json { render json: { success: false, errors: [ "That code didn't work. Try again." ] }, status: :unauthorized }
      end
    end
  end

  private

  def pending_user
    user_id = session[:two_factor_user_id]
    started_at = session[:two_factor_started_at].to_i
    return nil unless user_id

    if Time.current.to_i - started_at > PENDING_FOR
      clear_pending_two_factor
      return nil
    end

    user = User.active.find_by(id: user_id)
    user if user&.two_factor_enabled?
  end

  def clear_pending_two_factor
    session.delete(:two_factor_user_id)
    session.delete(:two_factor_started_at)
  end

  def rate_limited
    respond_to do |format|
      format.html { redirect_to new_two_factor_session_path, alert: "Try again later." }
      format.json { render json: { success: false, errors: [ "Try again later." ] }, status: :too_many_requests }
    end
  end
end
