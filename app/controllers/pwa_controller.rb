class PwaController < ApplicationController
  # Skip sidebar loading for PWA files (they don't need it and user might not be logged in)
  skip_before_action :load_channels_for_sidebar
  skip_before_action :load_organizations_for_sidebar
  skip_before_action :set_current_organization

  def manifest
    respond_to do |format|
      format.json { render template: "pwa/manifest", content_type: "application/json" }
      format.webmanifest { render template: "pwa/site", content_type: "application/manifest+json" }
    end
  end
end
