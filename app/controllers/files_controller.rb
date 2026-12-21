class FilesController < ApplicationController
  include ApplicationConstants
  include OrganizationFileAccess

  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :set_organization

  # GET /organizations/:organization_id/files
  # The Files page of the React SPA; data comes from Api::V1::FilesController
  def index
    render html: "", layout: "react"
  end

  # Where the composer says a file comes from, for the host's UploadPolicy
  UPLOAD_KINDS = %w[attachment voice_clip file share].freeze

  # POST /organizations/:organization_id/files
  # kind: attachment (the default), voice_clip, file or share. A host's
  # UploadPolicy refusing is a 403 with its reason (ErrorHandler).
  def create
    file = params[:file]

    unless file
      return render_error(errors: "No file provided", status: :unprocessable_entity)
    end

    # Same key, limit and storage as a bot posting files
    if OrganizationFileUpload.too_large?(file)
      return render_error(errors: OrganizationFileUpload.too_large_error, status: :unprocessable_entity)
    end

    kind = UPLOAD_KINDS.include?(params[:kind]) ? params[:kind].to_sym : :attachment
    blob = OrganizationFileUpload.call(file: file, organization: @organization, user: current_user, kind: kind)

    # Generate CDN URL for the file
    url = PresignedUrlService.generate_for_blob(blob: blob, wait_for_upload: true)

    # Signed for ActionText's "attachable" purpose, so the message the composer
    # posts embeds this blob. A plain to_sgid isn't found by ActionText, and the
    # file would then be stored as a remote image that no channel check sees.
    sgid = blob.attachable_sgid

    render json: {
      success: true,
      blob_id: blob.id,
      sgid: sgid,
      filename: blob.filename.to_s,
      url: url&.dig(:url),
      content_type: blob.content_type,
      byte_size: blob.byte_size
    }, status: :created
  rescue UploadPolicy::Denied
    raise
  rescue StandardError => e
    Rails.logger.error "File upload failed: #{e.message}"
    Rails.logger.error e.backtrace.join("\n")
    render_error(errors: "Failed to upload file: #{e.message}", status: :unprocessable_entity)
  end

  # GET /organizations/:organization_id/files/download
  # Generates a CDN URL for a file identified by its blob key
  def download
    blob_key = params[:key]

    unless blob_key
      return render_error(errors: "Key parameter is required", status: :unprocessable_entity)
    end

    begin
      # Full keys only: organizations/{org_id}/files/...
      blob = ActiveStorage::Blob.find_by(key: blob_key)

      unless blob
        return render_error(errors: "File not found", status: :not_found)
      end

      # Another organization's file, or one in a channel the user isn't in, is
      # reported as missing so its existence isn't revealed
      unless organization_file?(blob, @organization) && file_readable_by?(blob, current_user)
        return render_error(errors: "File not found", status: :not_found)
      end

      # Generate CDN URL
      url = PresignedUrlService.generate_for_blob(blob: blob, wait_for_upload: false, use_cache: false)

      unless url&.dig(:url)
        return render_error(errors: "Failed to generate download URL", status: :internal_server_error)
      end

      render json: { success: true, url: url[:url] }, status: :ok
    rescue StandardError => e
      Rails.logger.error "File download URL generation failed: #{e.message}"
      Rails.logger.error e.backtrace.join("\n")
      render_error(errors: "Failed to generate download URL: #{e.message}", status: :unprocessable_entity)
    end
  end

  # DELETE /organizations/:organization_id/files/:blob_id
  def destroy
    blob = ActiveStorage::Blob.find_by(id: params[:id])

    unless blob
      return render_error(errors: "File not found", status: :not_found)
    end

    # Only your own pending uploads in this organization; files already in a
    # message stay
    unless organization_file?(blob, @organization) && file_deletable_by?(blob, current_user)
      return render_error(errors: "File not found", status: :not_found)
    end

    # Purge the blob (deletes from R2 and removes blob record)
    blob.purge

    render_success(status: :ok)
  rescue StandardError => e
    Rails.logger.error "File deletion failed: #{e.message}"
    Rails.logger.error e.backtrace.join("\n")
    render_error(errors: "Failed to delete file: #{e.message}", status: :unprocessable_entity)
  end

  private

  def set_organization
    @organization = current_organization
  end
end
