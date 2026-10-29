# ThreadsController renders the Threads page of the React SPA.
# Data is fetched via Api::V1::ThreadsController (PCORE-234).
class ThreadsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /organizations/:id/threads
  def index
    render html: "", layout: "react"
  end
end
