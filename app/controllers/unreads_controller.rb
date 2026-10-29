# UnreadsController renders the All unreads page of the React SPA.
# Data is fetched via Api::V1::UnreadsController (PCORE-235).
class UnreadsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /organizations/:id/unreads
  def index
    render html: "", layout: "react"
  end
end
