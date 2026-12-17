# "Share to Parletto" from another app (PCORE-688). The installed web app's
# share target (public/site.webmanifest) POSTs what was shared to /share; the
# service worker (public/service-worker.js) keeps it in the browser and goes
# on to GET /share. The "Share to…" screen then uploads the files through the
# composer's own upload (FilesController#create, CSRF-protected), so nothing
# here stores anything.
#
# Signed out, GET /share goes through sign-in and comes back here.
class SharesController < ApplicationController
  before_action :require_organization
  before_action :require_organization_membership, only: :index

  # GET /share
  def show
    redirect_to organization_share_path(current_organization)
  end

  # GET /organizations/:organization_id/share: the "Share to…" screen (React)
  def index
    render html: "", layout: "react"
  end
end
