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

  def self.generate_for_organization_icon(organization:, wait_for_upload: false)
    return nil unless organization.icon.attached?

    blob = organization.icon.blob
    url = generate_cdn_url(key: blob.key)
    { url: url } if url
  end

  def self.generate_for_user_photo(user:, wait_for_upload: false)
    return nil unless user.photo.attached?

    blob = user.photo.blob
    url = generate_cdn_url(key: blob.key)
    { url: url } if url
  end

  # Generic method to generate CDN URL for any blob
  #
  # @param blob [ActiveStorage::Blob] The blob to generate URL for
  # @param wait_for_upload [Boolean] Ignored (kept for API compatibility)
  # @param use_cache [Boolean] Ignored (kept for API compatibility)
  # @return [Hash] Hash with :url key, or nil if generation fails
  def self.generate_for_blob(blob:, wait_for_upload: false, use_cache: true)
    return nil unless blob

    url = generate_cdn_url(key: blob.key)
    if url.nil?
      Rails.logger.warn "CDN URL generation failed for blob #{blob.id} (key: #{blob.key}). CDN host may not be configured."
    end
    { url: url } if url
  end
end
