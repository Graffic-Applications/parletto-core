class SessionsController < ApplicationController
  allow_unauthenticated_access only: %i[ new create ]
  rate_limit to: 10, within: 3.minutes, only: :create, with: -> { redirect_to new_session_path, alert: "Try again later." }

  def new
    # A fresh instance has nobody to log in as, so start at sign-up.
    return redirect_to signup_path if User.none?

    render html: "", layout: "react"
  end

  def create
    # Clear any existing session before attempting authentication
    if Current.session
      Current.session = nil
      cookies.delete(:session_id)
    end

    login_params = params.require(:session).permit(:email, :password)
    if user = User.authenticate_by(login_params)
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
end
