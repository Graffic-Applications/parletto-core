# PCORE-260: "Download my data" in Settings → About Me. Any signed-in user
# downloads their own profile and messages as JSON (see UserDataExport).
class UserDataExportsController < ApplicationController
  before_action :require_login
  # The user's own data, whatever their organizations require (PCORE-276)
  skip_before_action :require_two_factor_setup

  rate_limit to: 3, within: 10.minutes, only: :show, with: -> { export_rate_limited }

  def show
    export = UserDataExport.new(user: current_user)

    # Streamed: the body is built while it is sent. Last-Modified keeps
    # Rack::ETag from reading it all first to hash it.
    headers["Content-Type"] = "application/json"
    headers["Content-Disposition"] = ActionDispatch::Http::ContentDisposition.format(disposition: "attachment", filename: export.filename)
    headers["Cache-Control"] = "no-store"
    headers["Last-Modified"] = Time.current.httpdate
    headers["X-Accel-Buffering"] = "no"
    self.response_body = export
  end

  private

  def export_rate_limited
    respond_to do |format|
      format.html do
        flash[:alert] = "Too many exports. Try again in a few minutes."
        redirect_to user_settings_about_path
      end
      format.json { render json: { success: false, errors: [ "Too many exports. Try again in a few minutes." ] }, status: :too_many_requests }
    end
  end
end
