require "digest"

# Stores a file a message will embed, at organizations/{organization_id}/files/{random_id}.
# The composer's upload (FilesController#create) and a bot's message with
# files both come through here, so they share the key, the size
# limit and the storage, and both ask the host's UploadPolicy first (+kind+,
# see UploadPolicy::KINDS).
class OrganizationFileUpload
  class TooLarge < StandardError; end

  CHECKSUM_CHUNK_SIZE = 5.megabytes

  def self.too_large?(file)
    file.size > ApplicationConstants::MAX_FILE_SIZE
  end

  def self.too_large_error
    "File size must be less than #{ApplicationConstants::MAX_FILE_SIZE_MB}MB"
  end

  # Raises UploadPolicy::Denied, before anything is stored, when the policy says no.
  # +metadata+ is added to the blob's (a Slack import's file id, say).
  # @return [ActiveStorage::Blob]
  def self.call(file:, organization:, user:, kind: :attachment, metadata: {})
    raise TooLarge, too_large_error if too_large?(file)

    UploadPolicy.check!(organization: organization, user: user, byte_size: file.size,
      content_type: file.content_type, kind: kind)

    # This key is stored in the database. When uploading to R2, we strip the
    # "organizations/" prefix because the Worker expects keys without it.
    file_extension = File.extname(file.original_filename)
    random_id = SecureRandom.alphanumeric(28)
    storage_key = "organizations/#{organization.id}/files/#{random_id}#{file_extension}"

    # Calculate file metadata, in chunks: a file can be 50 MB
    file.rewind if file.respond_to?(:rewind)
    digest = Digest::MD5.new
    while (chunk = file.read(CHECKSUM_CHUNK_SIZE))
      digest << chunk
    end
    checksum = digest.base64digest
    file.rewind if file.respond_to?(:rewind)

    # Create blob with custom key. Marked as identified and analyzed: both would
    # download it by the database key, which isn't where R2 stores it (see below).
    # Embedding it in a message would then fail to save, or queue an AnalyzeJob
    # that can only fail. The uploader is recorded so only they may delete it
    # while it's still a pending upload.
    blob = ActiveStorage::Blob.new(
      filename: file.original_filename,
      content_type: file.content_type,
      byte_size: file.size,
      checksum: checksum,
      metadata: { identified: true, analyzed: true, uploaded_by_id: user.id, **metadata },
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
    # Temporarily update the key for upload, then restore it
    original_key = blob.key
    blob.update_column(:key, r2_key)
    begin
      blob.upload(file)
    rescue StandardError
      discard(blob)
      raise
    end
    blob.update_column(:key, original_key)
    blob.reload
    Rails.logger.info "File uploaded successfully to R2 with key: #{r2_key}, database key restored to: #{blob.key}"

    blob
  end

  # A write that failed part-way (a full disk, R2 unreachable) leaves the row
  # and part of the file under the stripped key, where nothing uses them and
  # PurgeAbandonedUploadsJob would only find them a day later. The file goes
  # first: on a full disk, deleting it frees the space the row's delete needs.
  def self.discard(blob)
    blob.service.delete(blob.key)
    blob.destroy!
  rescue StandardError => e
    Rails.logger.error "Could not clean up failed upload #{blob.id} (#{blob.key}): #{e.message}"
  end
  private_class_method :discard
end
