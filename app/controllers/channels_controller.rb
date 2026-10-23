# ChannelsController handles page navigation for the React SPA.
# All data operations have moved to Api::V1::ChannelsController.
class ChannelsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership

  # GET /channels, /organizations/:id
  def index
    render html: "", layout: "react"
  end

  # GET /channels/:id, /organizations/:id/channels/:id
  # No channel lookup here: a missing, deleted or inaccessible channel still
  # gets the shell, and the API's 404 makes React show "Channel not found".
  def show
    session[:last_channel_id] = params[:id]
    render html: "", layout: "react"
  end

  # GET /channels/:id/threads/:root_id, /organizations/:id/channels/:id/threads/:root_id
  def thread
    render html: "", layout: "react"
  end

  # GET /dms/new, /organizations/:id/dms/new
  def new_dm
    render html: "", layout: "react"
  end
end
