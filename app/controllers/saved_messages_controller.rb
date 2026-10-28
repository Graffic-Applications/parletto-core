# SavedMessagesController handles page navigation for the React SPA.
# Data is fetched via Api::V1::SavedMessagesController.
class SavedMessagesController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /organizations/:id/saved
  def index
    render html: "", layout: "react"
  end
end
