class PresignedUrlService
  # Generate a static, cacheable CDN URL for an object key.
  #
  # Requires credentials:
  #   asset_cookie:
  #     cdn_host: assets.<your-domain>.com
  #
  # Note: Database keys already include the "organizations/" prefix (e.g., "organizations/1/files/abc.png").
  # We use the key as-is for the CDN URL since the Worker expects paths with the prefix.
  #
  # Example:
  #   key: "organizations/1/files/abc.png" -> "https://assets.<your-domain>.com/organizations/1/files/abc.png"
  #   key: "users/8/photos/abc.png" -> "https://assets.<your-domain>.com/users/8/photos/abc.png"
  def self.generate_cdn_url(key:)
    host = AssetCookieService.cdn_host
    return nil if host.blank?

    key = key.to_s.sub(%r{^/}, "")
    "https://#{host}/#{key}"
  end

  # App URL for a blob, served by UploadsController after an authorization check.
  # Used when there is no assets CDN or the blob is stored on local disk (self-host).
  #
  # Example:
  #   key: "organizations/1/files/abc.png" -> "/uploads/organizations/1/files/abc.png"
  def self.generate_app_url(key:)
    Rails.application.routes.url_helpers.upload_path(key: key.to_s.sub(%r{^/}, ""))
  end

  # URL to display a blob: the CDN (R2 + asset Worker) when configured,
  # otherwise the authenticated app URL.
  def self.url_for_blob(blob)
    url = generate_cdn_url(key: blob.key) unless local_disk?(blob)
    url || generate_app_url(key: blob.key)
  end

  # Key the file is stored under in the storage service. Uploads strip the
  # "organizations/" or "users/" prefix from the database key, because the asset
  # Worker reads R2 objects without it (see ActiveStorageUploadService and FilesController).
  # Fall back to the database key for blobs stored under it.
  def self.storage_key_for(blob)
    stripped = blob.key.sub(%r{\A(?:organizations|users)/}, "")
    return blob.key if stripped == blob.key

    blob.service.exist?(stripped) ? stripped : blob.key
  end

  def self.local_disk?(blob)
    blob.service.is_a?(ActiveStorage::Service::DiskService)
  rescue StandardError
    false
  end

  def self.generate_for_organization_icon(organization:, wait_for_upload: false)
    return nil unless organization.icon.attached?

    { url: url_for_blob(organization.icon.blob) }
  end

  def self.generate_for_user_photo(user:, wait_for_upload: false)
    return nil unless user.photo.attached?

    { url: url_for_blob(user.photo.blob) }
  end

  # Generic method to generate a display URL for any blob
  #
  # @param blob [ActiveStorage::Blob] The blob to generate URL for
  # @param wait_for_upload [Boolean] Ignored (kept for API compatibility)
  # @param use_cache [Boolean] Ignored (kept for API compatibility)
  # @return [Hash] Hash with :url key, or nil without a blob
  def self.generate_for_blob(blob:, wait_for_upload: false, use_cache: true)
    return nil unless blob

    { url: url_for_blob(blob) }
  end
end
