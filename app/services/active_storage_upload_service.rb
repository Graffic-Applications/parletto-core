class ActiveStorageUploadService
  class ValidationError < StandardError; end
  class UploadError < StandardError; end

  attr_reader :record, :attachment_name, :file, :options

  # Initialize the service with the record, attachment name, file, and options
  #
  # @param record [ActiveRecord::Base] The record to attach the file to
  # @param attachment_name [Symbol] The name of the attachment (e.g., :icon)
  # @param file [ActionDispatch::Http::UploadedFile] The file to upload
  # @param options [Hash] Optional configuration
  #   - max_size: Maximum file size in bytes (default: 5.megabytes)
  #   - allowed_content_types: Array of allowed content types or regex pattern (default: ["image/*"])
  #   - key_prefix: Custom prefix for the storage key (default: "#{record.class.name.downcase}s/#{record.id}")
  #   - key_suffix: Custom suffix for the storage key (default: SecureRandom.alphanumeric(28))
  #   - purge_existing: Whether to purge existing attachments (default: true)
  #   - generate_url: Whether to generate presigned URL after upload (default: false)
  #   - url_service: Service class to use for generating URLs (default: PresignedUrlService)
  #   - wait_for_upload: Whether to wait for upload before generating URL (default: false)
  def initialize(record:, attachment_name:, file:, **options)
    @record = record
    @attachment_name = attachment_name
    @file = file
    @options = {
      max_size: 5.megabytes,
      allowed_content_types: [ "image/*" ],
      purge_existing: true,
      generate_url: false,
      wait_for_upload: false
    }.merge(options)
  end

  # Main method to upload a file
  #
  # @return [Hash] Result hash with :blob and optionally :url
  # @raise [ValidationError] If file validation fails
  # @raise [UploadError] If upload process fails
  def upload
    validate_file!
    purge_existing_attachment! if @options[:purge_existing]
    blob = create_and_upload_blob
    attach_blob(blob)

    result = { blob: blob }
    result[:url] = generate_url_for_blob(blob) if @options[:generate_url]
    result
  rescue StandardError => e
    Rails.logger.error "ActiveStorageUploadService failed: #{e.message}"
    Rails.logger.error e.backtrace.join("\n")
    raise UploadError, "Failed to upload file: #{e.message}"
  end

  # Validate file size and content type
  #
  # @raise [ValidationError] If validation fails
  def validate_file!
    raise ValidationError, "No file provided" unless @file.present?

    validate_file_size!
    validate_content_type!
  end

  # Purge existing attachment if it exists
  def purge_existing_attachment!
    attachment = @record.send(@attachment_name)

    return unless attachment.attached?

    old_blob = attachment.blob
    Rails.logger.info "Purging existing #{@attachment_name} with key: #{old_blob.key}, id: #{old_blob.id}"

    begin
      attachment.purge
      Rails.logger.info "Purge complete"
    rescue => e
      Rails.logger.warn "Purge raised error: #{e.class} - #{e.message}"

      # Manual cleanup if purge fails
      cleanup_attachment_manually(old_blob)
    end
  end

  # Create blob with custom key and upload file
  #
  # @return [ActiveStorage::Blob] The created blob
  def create_and_upload_blob
    custom_key = generate_storage_key

    Rails.logger.info "Creating blob with custom key: #{custom_key}"

    # Calculate file metadata
    @file.rewind if @file.respond_to?(:rewind)
    checksum = Digest::MD5.base64digest(@file.read)
    @file.rewind if @file.respond_to?(:rewind)
    byte_size = @file.size
    filename = @file.original_filename
    content_type = @file.content_type

    # Get the service name from the attachment configuration
    # The service is stored as :service_name in the reflection options, not :service
    reflection = @record.class.reflect_on_attachment(@attachment_name)
    service_name = if reflection && reflection.options[:service_name]
      reflection.options[:service_name].to_s
    else
      # Fallback to default service if no service_name specified
      Rails.application.config.active_storage.service.to_s
    end

    # Create blob record
    blob = ActiveStorage::Blob.new(
      filename: filename,
      content_type: content_type,
      byte_size: byte_size,
      checksum: checksum,
      service_name: service_name
    )

    # Save blob (auto-generates key)
    blob.save!
    Rails.logger.info "Blob saved with auto-generated key: #{blob.key}"

    # Update key to our custom value
    # Use update! to ensure validations pass (key must be unique)
    blob.update!(key: custom_key)
    blob.reload

    unless blob.key == custom_key
      raise UploadError, "Failed to update blob key. Expected: #{custom_key}, Got: #{blob.key}"
    end

    Rails.logger.info "Blob reloaded with custom key: #{blob.key}"

    # Upload file
    @file.rewind if @file.respond_to?(:rewind)
    blob.upload(@file)
    Rails.logger.info "File uploaded successfully to key: #{blob.key}"

    blob
  rescue => e
    Rails.logger.error "Error during blob creation/upload: #{e.class}: #{e.message}"
    Rails.logger.error e.backtrace.first(10).join("\n")
    raise
  end

  # Attach blob to the record
  #
  # @param blob [ActiveStorage::Blob] The blob to attach
  def attach_blob(blob)
    attachment = @record.send(@attachment_name)
    attachment.attach(blob)

    # Reload to ensure attachment is saved
    @record.reload

    unless attachment.attached?
      raise UploadError, "Failed to attach #{@attachment_name}"
    end

    Rails.logger.info "#{@attachment_name.capitalize} attached with blob key: #{blob.key}, filename: #{blob.filename}"
  end

  # Generate presigned URL for the blob
  #
  # @param blob [ActiveStorage::Blob] The blob to generate URL for
  # @return [String, nil] The presigned URL or nil if generation fails
  def generate_url_for_blob(blob)
    return nil unless @options[:url_service]

    url_service = @options[:url_service]

    # Try to use a generic method if available
    if url_service.respond_to?(:generate_for_blob)
      result = url_service.generate_for_blob(
        blob: blob,
        wait_for_upload: @options[:wait_for_upload]
      )
      return result[:url] if result.is_a?(Hash) && result[:url]
      return result if result.is_a?(String)
    end

    # Fallback: generate directly from key
    if url_service.respond_to?(:generate_presigned_get_url)
      url_service.generate_presigned_get_url(
        key: blob.key,
        wait_for_upload: @options[:wait_for_upload]
      )
    else
      Rails.logger.warn "URL service #{url_service} does not support URL generation"
      nil
    end
  end

  private

  # Validate file size
  #
  # @raise [ValidationError] If file is too large
  def validate_file_size!
    if @file.size > @options[:max_size]
      max_size_mb = (@options[:max_size].to_f / 1.megabyte).round(2)
      raise ValidationError, "File size must be less than #{max_size_mb}MB"
    end
  end

  # Validate content type
  #
  # @raise [ValidationError] If content type is not allowed
  def validate_content_type!
    return unless @file.content_type.present?

    allowed_types = @options[:allowed_content_types]
    content_type = @file.content_type

    # Support both array of strings/regex and single string/regex
    allowed_types = [ allowed_types ] unless allowed_types.is_a?(Array)

    is_valid = allowed_types.any? do |allowed|
      if allowed.is_a?(Regexp)
        content_type.match?(allowed)
      elsif allowed.include?("*")
        # Handle wildcards like "image/*"
        pattern = allowed.gsub("*", ".*")
        content_type.match?(/^#{pattern}$/)
      else
        content_type == allowed
      end
    end

    unless is_valid
      raise ValidationError, "File must be one of: #{allowed_types.join(', ')}"
    end
  end

  # Generate storage key for the file
  #
  # @return [String] The storage key
  def generate_storage_key
    prefix = @options[:key_prefix] || "#{@record.class.name.downcase}s/#{@record.id}"
    suffix = @options[:key_suffix] || SecureRandom.alphanumeric(28)
    folder = @options[:key_folder] || @attachment_name.to_s.pluralize

    "#{prefix}/#{folder}/#{suffix}"
  end

  # Manually clean up attachment if purge fails
  #
  # @param old_blob [ActiveStorage::Blob] The blob to clean up
  def cleanup_attachment_manually(old_blob)
    # Try to delete attachment record
    begin
      attachment = ActiveStorage::Attachment.find_by(
        record_type: @record.class.name,
        record_id: @record.id,
        name: @attachment_name.to_s
      )
      attachment&.destroy
      Rails.logger.info "Manually deleted attachment record"
    rescue => e
      Rails.logger.warn "Failed to delete attachment: #{e.message}"
    end

    # Try to delete blob record
    begin
      blob_record = ActiveStorage::Blob.find_by(id: old_blob.id)
      blob_record&.destroy
      Rails.logger.info "Manually deleted blob record"
    rescue => e
      Rails.logger.warn "Failed to destroy blob record: #{e.message}"
    end
  end
end
