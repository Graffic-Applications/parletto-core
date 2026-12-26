# MentionsController handles page navigation for the React SPA.
# Data is fetched via Api::V1::MentionsController.
class MentionsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /mentions, /organizations/:id/mentions, /organizations/:id/activity
  def index
    render html: "", layout: "react"
  end
end
