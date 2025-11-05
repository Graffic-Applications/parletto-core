require "digest"

class FilesController < ApplicationController
  before_action :require_login
  before_action :require_organization
  before_action :require_organization_membership
  before_action :set_organization

  # POST /organizations/:organization_id/files
  def create
    file = params[:file]
    
    unless file
      render json: { error: "No file provided" }, status: :unprocessable_entity
      return
    end

    begin
      # Validate file size (50MB max)
      max_size = 50.megabytes
      if file.size > max_size
        render json: { error: "File size must be less than 50MB" }, status: :unprocessable_entity
        return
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

      render json: {
        success: true,
        blob_id: blob.id,
        filename: blob.filename.to_s,
        url: url&.dig(:url),
        content_type: blob.content_type,
        byte_size: blob.byte_size
      }, status: :created
    rescue StandardError => e
      Rails.logger.error "File upload failed: #{e.message}"
      Rails.logger.error e.backtrace.join("\n")
      render json: { error: "Failed to upload file: #{e.message}" }, status: :unprocessable_entity
    end
  end

  # DELETE /organizations/:organization_id/files/:blob_id
  def destroy
    blob = ActiveStorage::Blob.find_by(id: params[:id])
    
    unless blob
      render json: { error: "File not found" }, status: :not_found
      return
    end

    # Verify the blob belongs to this organization (check key prefix)
    unless blob.key.start_with?("#{@organization.id}/files/")
      render json: { error: "You don't have permission to delete this file" }, status: :forbidden
      return
    end

    begin
      # Purge the blob (deletes from R2 and removes blob record)
      blob.purge
      
      render json: { success: true }, status: :ok
    rescue StandardError => e
      Rails.logger.error "File deletion failed: #{e.message}"
      Rails.logger.error e.backtrace.join("\n")
      render json: { error: "Failed to delete file: #{e.message}" }, status: :unprocessable_entity
    end
  end

  private

  def set_organization
    @organization = current_organization
  end
end

