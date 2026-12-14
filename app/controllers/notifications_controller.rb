# The notification inbox page, /notifications: the bell in the org rail, and
# where the push for an invitation opens. React renders it from
# /api/v1/notifications.
class NotificationsController < ApplicationController
  before_action :require_login
  # An invitation to another organization isn't held back by one requiring
  # two-factor sign-in, as on the onboarding page
  skip_before_action :require_two_factor_setup

  def index
    render html: "", layout: "react"
  end
end
