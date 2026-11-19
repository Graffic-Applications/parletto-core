# The away email's "Stop these emails" link (AwayDigestMailer). No sign-in:
# the signed token in the link names the user. GET shows a button, since mail
# scanners open links; the POST turns users.away_digest_enabled off, as the
# Settings → Notifications option does. A mail client's one-click unsubscribe
# (RFC 8058) POSTs straight to the same URL, without a CSRF token.
class AwayDigestUnsubscribesController < ApplicationController
  allow_unauthenticated_access
  skip_before_action :require_two_factor_setup
  skip_forgery_protection only: :create
  rate_limit to: 30, within: 3.minutes, with: -> { head :too_many_requests }

  before_action :set_user

  def show
    render layout: false, status: @user ? :ok : :not_found
  end

  def create
    @user&.update!(away_digest_enabled: false)
    @unsubscribed = @user.present?
    render :show, layout: false, status: @user ? :ok : :not_found
  end

  private

  def set_user
    @user = User.active.find_by_away_digest_unsubscribe_token(params[:token])
  end
end
