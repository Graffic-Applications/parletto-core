require "digest"

class FilesController < ApplicationController
  include ApplicationConstants
  include OrganizationFileAccess

  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :set_organization

  # POST /organizations/:organization_id/files
  def create
    file = params[:file]

    unless file
      return render_error(errors: "No file provided", status: :unprocessable_entity)
    end

    # Validate file size
    if file.size > ApplicationConstants::MAX_FILE_SIZE
      return render_error(errors: "File size must be less than #{ApplicationConstants::MAX_FILE_SIZE_MB}MB", status: :unprocessable_entity)
    end

    # Generate storage key at organizations/{organization_id}/files/{random_id}
    # Note: This key is stored in the database. When uploading to R2, we strip
    # the "organizations/" prefix because the Worker expects keys without it.
    file_extension = File.extname(file.original_filename)
    random_id = SecureRandom.alphanumeric(28)
    storage_key = "organizations/#{@organization.id}/files/#{random_id}#{file_extension}"

    # Calculate file metadata
    file.rewind if file.respond_to?(:rewind)
    checksum = Digest::MD5.base64digest(file.read)
    file.rewind if file.respond_to?(:rewind)

    # Create blob with custom key. Marked as identified and analyzed: both would
    # download it by the database key, which isn't where R2 stores it (see below).
    # Embedding it in a message would then fail to save, or queue an AnalyzeJob
    # that can only fail.
    blob = ActiveStorage::Blob.new(
      filename: file.original_filename,
      content_type: file.content_type,
      byte_size: file.size,
      checksum: checksum,
      metadata: { identified: true, analyzed: true },
      service_name: Rails.application.config.active_storage.service.to_s
    )

    # Save blob (auto-generates key)
    blob.save!

    # Update key to our custom value
    blob.update_column(:key, storage_key)
    blob.reload

    # Upload file to R2
    # Note: The Worker strips "organizations/" prefix when fetching from R2,
    # so we need to upload with the key without that prefix
    file.rewind if file.respond_to?(:rewind)
    r2_key = blob.key.sub(%r{^organizations/}, "")
    Rails.logger.info "Attempting to upload file to service: #{blob.service_name}, database key: #{blob.key}, R2 key: #{r2_key}"
    begin
      # Temporarily update the key for upload, then restore it
      original_key = blob.key
      blob.update_column(:key, r2_key)
      blob.upload(file)
      blob.update_column(:key, original_key)
      blob.reload
      Rails.logger.info "File uploaded successfully to R2 with key: #{r2_key}, database key restored to: #{blob.key}"

    end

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
  rescue StandardError => e
    Rails.logger.error "File upload failed: #{e.message}"
    Rails.logger.error e.backtrace.join("\n")
    render_error(errors: "Failed to upload file: #{e.message}", status: :unprocessable_entity)
  end

  # GET /organizations/:organization_id/files/download
  # Generates a CDN URL for a file identified by SGID or blob key
  def download
    sgid = params[:sgid]
    blob_key = params[:key]

    unless sgid || blob_key
      return render_error(errors: "SGID or key parameter is required", status: :unprocessable_entity)
    end

    begin
      blob = if sgid
        # Find blob from SGID (for new attachments)
        GlobalID::Locator.locate_signed(sgid, for: "ActiveStorage::Blob")
      else
        # Find blob by key (for old attachments without SGID)
        # Try the key as-is first (handles full keys: organizations/{org_id}/files/...)
        blob = ActiveStorage::Blob.find_by(key: blob_key)
        blob
      end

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
    rescue ActiveSupport::MessageVerifier::InvalidSignature
      render_error(errors: "Invalid file identifier", status: :bad_request)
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

    # Only this organization's pending uploads; files already in a message stay
    unless organization_file?(blob, @organization) && file_deletable?(blob)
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
