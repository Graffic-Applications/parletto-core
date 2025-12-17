# ChannelsController handles page navigation for the React SPA.
# All data operations have moved to Api::V1::ChannelsController.
class ChannelsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :set_channel, only: [ :show ]

  # GET /channels, /organizations/:id
  def index
    render html: "", layout: "react"
  end

  # GET /channels/:id, /organizations/:id/channels/:id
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

  private

  def set_channel
    @channel = current_organization.channels.find(params[:id])

    # Redirect back to the channels index if the channel is deleted
    # or the current user is not a member. The React app relies on
    # the API for data access; this keeps the HTML shell safe.
    if @channel.deleted? || !current_user.channel_memberships.exists?(channel: @channel)
      redirect_to channels_path and return
    end
  end
end
