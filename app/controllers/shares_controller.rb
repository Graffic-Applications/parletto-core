# "Share to Parletto" from another app: the installed PWA's Web Share Target
# (share_target in public/site.webmanifest) posts what was shared here.
#
# The files are stored as the signed-in user's pending uploads in their
# current organization, the same as the composer's own uploads
# (OrganizationFileUpload: key, 50 MB limit, uploader). The response is a
# handoff page that keeps the shared items in the tab's sessionStorage and
# moves on to the "Share to…" screen, where the user picks a channel or DM and
# the items land in its composer, unsent. The items aren't kept in the cookie
# session, which a long shared text would overflow.
#
# Signed out, there is no organization to store files in, so only the text
# and link are kept; after sign-in, GET /share opens the screen.
class SharesController < ApplicationController
  # Same as a message's files (Api::V1::MessagesController)
  MAX_FILES = 10
  # The text fields of a share; anything longer is cut
  MAX_TEXT_LENGTH = 10_000

  # The share target's POST comes from the system share sheet, without the
  # page's CSRF token. It only stores the user's own pending uploads; nothing
  # is posted until they pick a conversation and send.
  skip_forgery_protection only: :create
  # Signed out, the text and link are kept for after sign-in
  allow_unauthenticated_access only: :create

  before_action :require_organization, only: [ :show, :index ]
  before_action :require_organization_membership, only: :index

  # POST /share
  def create
    @payload = {
      title: text_param(:title),
      text: text_param(:text),
      url: text_param(:url),
      files: [],
      errors: []
    }
    files = shared_files

    if logged_in? && current_organization && current_user.member_of?(current_organization)
      store_files(files)
      @payload[:organization_id] = current_organization.id
      @next_path = organization_share_path(current_organization)
    else
      @payload[:dropped_files] = files.size
      session[:return_to_after_authenticating] = share_url if !logged_in?
      @next_path = logged_in? ? share_path : login_path
    end

    render :create, layout: false
  end

  # GET /share: after signing in, or reloaded
  def show
    redirect_to organization_share_path(current_organization)
  end

  # GET /organizations/:organization_id/share: the "Share to…" screen (React)
  def index
    render html: "", layout: "react"
  end

  private

  def text_param(name)
    value = params[name]
    return nil unless value.is_a?(String)

    value.strip.presence&.truncate(MAX_TEXT_LENGTH)
  end

  # The manifest names the field "files"; a single file may arrive bare
  def shared_files
    Array.wrap(params[:files]).select { |file| file.respond_to?(:original_filename) }
  end

  def store_files(files)
    if files.size > MAX_FILES
      @payload[:errors] << "You can share up to #{MAX_FILES} files at once. The first #{MAX_FILES} were kept."
      files = files.first(MAX_FILES)
    end

    files.each do |file|
      if OrganizationFileUpload.too_large?(file)
        @payload[:errors] << "#{file.original_filename}: #{OrganizationFileUpload.too_large_error}"
        next
      end

      blob = OrganizationFileUpload.call(file: file, organization: current_organization, user: current_user)
      url = PresignedUrlService.generate_for_blob(blob: blob, wait_for_upload: true)
      @payload[:files] << {
        blob_id: blob.id,
        sgid: blob.attachable_sgid,
        filename: blob.filename.to_s,
        url: url&.dig(:url),
        content_type: blob.content_type,
        byte_size: blob.byte_size
      }
    rescue StandardError => e
      Rails.logger.error "Shared file upload failed: #{e.message}"
      @payload[:errors] << "#{file.original_filename}: the file could not be stored."
    end
  end
end
