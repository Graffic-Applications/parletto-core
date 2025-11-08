require "digest"

class FilesController < ApplicationController
  include ApplicationConstants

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

    # Generate storage key at {organization_id}/files/{random_id}
    file_extension = File.extname(file.original_filename)
    random_id = SecureRandom.alphanumeric(28)
    storage_key = "#{@organization.id}/files/#{random_id}#{file_extension}"

    # Calculate file metadata
    file.rewind if file.respond_to?(:rewind)
    checksum = Digest::MD5.base64digest(file.read)
    file.rewind if file.respond_to?(:rewind)

    # Create blob with custom key
    blob = ActiveStorage::Blob.new(
      filename: file.original_filename,
      content_type: file.content_type,
      byte_size: file.size,
      checksum: checksum,
      service_name: Rails.application.config.active_storage.service.to_s
    )

    # Save blob (auto-generates key)
    blob.save!

    # Update key to our custom value
    blob.update_column(:key, storage_key)
    blob.reload

    # Upload file to R2
    file.rewind if file.respond_to?(:rewind)
    blob.upload(file)

    # Generate presigned URL for the file
    url = PresignedUrlService.generate_for_blob(blob: blob, wait_for_upload: true)

    # Generate sgid (signed global ID) for ActionText
    sgid = blob.to_sgid.to_s

    response_data = {
      success: true,
      blob_id: blob.id,
      sgid: sgid,
      filename: blob.filename.to_s,
      url: url&.dig(:url),
      content_type: blob.content_type,
      byte_size: blob.byte_size
    }

    Rails.logger.info "[FILES_CONTROLLER] File upload successful - blob_id: #{blob.id}, sgid: #{sgid}, filename: #{blob.filename.to_s}, content_type: #{blob.content_type}, url: #{url&.dig(:url)}"

    render json: response_data, status: :created
  rescue StandardError => e
    Rails.logger.error "File upload failed: #{e.message}"
    Rails.logger.error e.backtrace.join("\n")
    render_error(errors: "Failed to upload file: #{e.message}", status: :unprocessable_entity)
  end

  # DELETE /organizations/:organization_id/files/:blob_id
  def destroy
    blob = ActiveStorage::Blob.find_by(id: params[:id])

    unless blob
      return render_error(errors: "File not found", status: :not_found)
    end

    # Verify the blob belongs to this organization (check key prefix)
    unless blob.key.start_with?("#{@organization.id}/files/")
      return render_error(errors: "You don't have permission to delete this file", status: :forbidden)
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
