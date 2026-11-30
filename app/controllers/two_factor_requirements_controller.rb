# "Set up two-factor sign-in to continue": where members of an
# organization that requires two-factor sign-in land until theirs is on.
# The page sets it up through /api/v1/users/current/two_factor, then goes
# back to return_to.
class TwoFactorRequirementsController < ApplicationController
  before_action :require_login
  skip_before_action :require_two_factor_setup

  def show
    organization = current_user.organizations.find_by(id: params[:organization_id])
    return redirect_to root_path unless organization
    return redirect_to(safe_return_to || organization_organization_root_path(organization)) unless current_user.two_factor_missing_for?(organization)

    render html: "", layout: "react"
  end

  private

  # Only paths on this site. URI.parse refuses tabs, newlines, spaces and
  # backslashes, which browsers drop or read as "/" (so "/\t/evil" is
  # "//evil"); Rails would refuse those as open redirects with a 500.
  def safe_return_to
    path = params[:return_to].to_s
    return unless path.start_with?("/") && !path.start_with?("//")

    uri = URI.parse(path)
    path if uri.scheme.nil? && uri.host.nil?
  rescue URI::InvalidURIError
    nil
  end
end
