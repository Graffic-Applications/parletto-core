# ChannelsController handles page navigation for the React SPA.
# All data operations have moved to Api::V1::ChannelsController.
class ChannelsController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :redirect_to_channel_organization, only: [ :show, :thread ]

  # GET /channels, /organizations/:id
  def index
    render html: "", layout: "react"
  end

  # GET /channels/:id, /organizations/:id/channels/:id
  # A missing, deleted or inaccessible channel still gets the shell, and the
  # API's 404 makes React show "Channel not found". One the user can open in
  # another of their organizations redirects there first.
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

  # A channel id from another organization (a link or notification opened
  # while this browser is in a different one) goes to that organization once,
  # instead of 404ing under this one (PCORE-610)
  def redirect_to_channel_organization
    channel = channel_in_other_organization(params[:id])
    return unless channel

    path = if action_name == "thread"
      organization_organization_channel_thread_path(channel.organization_id, channel, params[:root_id])
    else
      organization_organization_channel_path(channel.organization_id, channel)
    end
    path += "?#{request.query_string}" if request.query_string.present?
    redirect_to path
  end
end
