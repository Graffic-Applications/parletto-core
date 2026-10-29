# DraftsController renders the Drafts page of the React SPA. Drafts live in
# the browser's localStorage, so there is no API behind it (PCORE-227).
class DraftsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /organizations/:id/drafts
  def index
    render html: "", layout: "react"
  end
end
