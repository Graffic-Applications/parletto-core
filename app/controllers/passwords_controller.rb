class PasswordsController < ApplicationController
  allow_unauthenticated_access
  skip_before_action :require_two_factor_setup
  before_action :set_user_by_token, only: %i[ edit update ]
  rate_limit to: 10, within: 3.minutes, only: :create, with: -> { rate_limited }
  # Also per address, so one inbox cannot be flooded with reset mail from many IPs
  rate_limit to: 10, within: 3.minutes, only: :create, name: "account",
    by: -> { reset_email }, if: -> { reset_email.present? }, with: -> { rate_limited }

  def new
    # The page says so before anyone types an email address
    @mail_not_configured = !ApplicationMailer.configured?
    render html: "", layout: "react"
  end

  def create
    unless ApplicationMailer.configured?
      message = "#{ApplicationMailer::NOT_CONFIGURED_MESSAGE} Password reset instructions cannot be sent. " \
        "Ask the person who runs this server to reset your password."
      respond_to do |format|
        format.html { redirect_to new_password_path, alert: message }
        format.json { render json: { success: false, errors: [ message ] }, status: :unprocessable_entity }
      end
      return
    end

    if user = User.active.find_by(email: params[:email_address])
      PasswordsMailer.reset(user).deliver_later
    end

    respond_to do |format|
      format.html { redirect_to new_session_path, notice: "Password reset instructions sent (if user with that email address exists)." }
      format.json { render json: { success: true, message: "Password reset instructions sent (if user with that email address exists).", redirect_url: new_session_path } }
    end
  end

  def edit
    render html: "", layout: "react"
  end

  def update
    @user.assign_attributes(params.permit(:password, :password_confirmation))
    saved = User.transaction do
      @user.save(context: %i[update password_reset]).tap do |ok|
        AuditEvent.record_for_organizations_of!(@user, action: "password_changed", metadata: { via: "reset" }) if ok && @user.saved_change_to_password_digest?
      end
    end
    if saved
      @user.sessions.destroy_all
      respond_to do |format|
        format.html { redirect_to new_session_path, notice: "Password has been reset." }
        format.json { render json: { success: true, message: "Password has been reset.", redirect_url: new_session_path } }
      end
    else
      respond_to do |format|
        format.html { redirect_to edit_password_path(params[:token]), alert: @user.errors.full_messages.to_sentence }
        format.json { render json: { success: false, errors: @user.errors.full_messages }, status: :unprocessable_entity }
      end
    end
  end

  private
    def set_user_by_token
      @user = User.find_by_password_reset_token!(params[:token])
    rescue ActiveSupport::MessageVerifier::InvalidSignature
      respond_to do |format|
        format.html { redirect_to new_password_path, alert: "Password reset link is invalid or has expired." }
        format.json { render json: { success: false, errors: [ "Password reset link is invalid or has expired." ] }, status: :unprocessable_entity }
      end
    end

    # Normalized like User#email; unknown addresses count too.
    def reset_email
      params[:email_address].to_s.strip.downcase
    end

    def rate_limited
      respond_to do |format|
        format.html { redirect_to new_password_path, alert: "Try again later." }
        format.json { render json: { success: false, errors: [ "Try again later." ] }, status: :too_many_requests }
      end
    end
end
