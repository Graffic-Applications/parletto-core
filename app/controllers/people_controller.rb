# PeopleController renders the People page of the React SPA.
# Data is fetched via Api::V1::PeopleController (PCORE-255).
class PeopleController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /organizations/:id/people
  def index
    render html: "", layout: "react"
  end
end
