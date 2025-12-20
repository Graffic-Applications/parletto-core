class PresignedUrlService
  # Generate a static, cacheable CDN URL for an object key.
  #
  # Requires credentials:
  #   asset_cookie:
  #     cdn_host: assets.<your-domain>.com
  #
  # Example:
  #   key: "3/files/abc.png" -> "https://assets.<your-domain>.com/3/files/abc.png"
  def self.generate_cdn_url(key:)
    host = AssetCookieService.cdn_host
    return nil if host.blank?

    key = key.to_s.sub(%r{^/}, "")
    "https://#{host}/#{key}"
  end

  # Generate and cache a presigned GET URL for a given object key.
  # Caches by storage bucket + key + expiry window to avoid repeated signing.
  # Cache duration is slightly less than the requested expiry to minimize stale entries.
  def self.generate_presigned_get_url(key:, expires_in: 1.hour, wait_for_upload: false, service: nil, use_cache: true)
    service ||= ActiveStorage::Blob.service
    return nil unless service.is_a?(ActiveStorage::Service::S3Service)

    require "aws-sdk-s3" unless defined?(Aws::S3)

    bucket_obj = service.bucket
    bucket_name = bucket_obj.is_a?(String) ? bucket_obj : bucket_obj.name

    # Get the actual S3 client from the resource
    resource = service.client
    s3_client = if resource.is_a?(Aws::S3::Resource)
                  resource.client
    elsif resource.respond_to?(:client)
                  resource.client
    else
      # Create a new client with service configuration
      Aws::S3::Client.new(
                    access_key_id: service.public_send(:access_key_id),
                    secret_access_key: service.public_send(:secret_access_key),
                    region: service.public_send(:region),
                    endpoint: service.public_send(:endpoint),
                    force_path_style: service.public_send(:force_path_style)
                  )
    end

    # If wait_for_upload is true, wait for the file to exist in R2
    # Note: Presigned URLs can be generated even if the file doesn't exist yet
    # They just won't work when accessed until the file is uploaded
    if wait_for_upload
      max_attempts = 20
      attempt = 0
      file_exists = false

      while attempt < max_attempts && !file_exists
        begin
          s3_client.head_object(bucket: bucket_name, key: key)
          file_exists = true
          Rails.logger.info "File #{key} found in R2 on attempt #{attempt + 1}"
        rescue Aws::S3::Errors::NotFound
          attempt += 1
          if attempt < max_attempts
            sleep(0.2) # Wait 200ms before retrying
          end
        rescue StandardError => e
          Rails.logger.warn "Error checking file existence in R2: #{e.message} - generating URL anyway"
          # Continue to generate URL even if check fails
          break
        end
      end

      unless file_exists
        Rails.logger.warn "File #{key} not found in R2 after #{attempt} attempts, but generating presigned URL anyway (file may still be uploading)"
      end
    end

    if use_cache
      cache_key = [
        "presigned:get:v1",
        bucket_name,
        key,
        expires_in.to_i
      ].join(":")

      # Cache slightly less than requested expiry to avoid returning expired URLs
      cache_ttl = [ expires_in.to_i - 60, 60 ].max # at least 60s

      Rails.cache.fetch(cache_key, expires_in: cache_ttl) do
        Aws::S3::Presigner.new(client: s3_client).presigned_url(
          :get_object,
          bucket: bucket_name,
          key: key,
          expires_in: expires_in.to_i
        )
      end
    else
      Aws::S3::Presigner.new(client: s3_client).presigned_url(
        :get_object,
        bucket: bucket_name,
        key: key,
        expires_in: expires_in.to_i
      )
    end
  rescue StandardError => e
    Rails.logger.error "Failed to generate presigned GET URL: #{e.message}"
    Rails.logger.error e.backtrace.join("\n")
    nil
  end


  # Normalize user photo key to ensure it has the "users" prefix
  # Handles cases where blob keys might be stored as "8/photos/..." instead of "users/8/photos/..."
  def self.normalize_user_photo_key(key:, user_id:)
    return key if key.blank?

    # If key already starts with "users/", return as-is
    return key if key.start_with?("users/")

    # If key starts with just the user_id (e.g., "8/photos/..."), add "users/" prefix
    if key.match?(%r{^#{user_id}/})
      return "users/#{key}"
    end

    # Otherwise, try to extract user_id from key pattern like "8/photos/..."
    match = key.match(%r{^(\d+)/photos/})
    if match
      return "users/#{key}"
    end

    # If we can't determine, return as-is (will likely fail auth but preserves original behavior)
    key
  end

  def self.generate_for_organization_icon(organization:, wait_for_upload: false)
    return nil unless organization.icon.attached?

    blob = organization.icon.blob
    url = generate_cdn_url(key: blob.key) || generate_presigned_get_url(key: blob.key, wait_for_upload: wait_for_upload)
    { url: url } if url
  end

  def self.generate_for_user_photo(user:, wait_for_upload: false)
    return nil unless user.photo.attached?

    blob = user.photo.blob
    # Get the service from the blob's service_name
    blob_service = blob.service if blob.respond_to?(:service)
    url = generate_cdn_url(key: blob.key) || generate_presigned_get_url(key: blob.key, wait_for_upload: wait_for_upload, service: blob_service)
    { url: url } if url
  end

  # Generic method to generate presigned URL for any blob
  #
  # @param blob [ActiveStorage::Blob] The blob to generate URL for
  # @param wait_for_upload [Boolean] Whether to wait for file to exist before generating URL
  # @param use_cache [Boolean] Whether to use cache when generating URL (default: true)
  # @return [Hash] Hash with :url key, or nil if generation fails
  def self.generate_for_blob(blob:, wait_for_upload: false, use_cache: true)
    return nil unless blob

    # Get the service from the blob's service_name
    blob_service = blob.service if blob.respond_to?(:service)
    # Normalize key to ensure it has the "users" prefix for CDN URLs
    normalized_key = normalize_user_photo_key(key: blob.key, user_id: user.id)
    url =
      generate_cdn_url(key: normalized_key) ||
      generate_presigned_get_url(key: blob.key, wait_for_upload: wait_for_upload, service: blob_service, use_cache: use_cache)
    { url: url } if url
  end
end
