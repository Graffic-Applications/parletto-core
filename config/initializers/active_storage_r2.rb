# Cloudflare R2 compatibility
# We use pinned older versions of aws-sdk-s3 (1.170) and aws-sdk-core (3.211)
# to avoid checksum compatibility issues with R2. Newer versions of the AWS SDK
# try to use multiple checksum algorithms which R2 doesn't support.
#
# This initializer is kept for any future R2-specific configuration if needed.

Rails.application.config.after_initialize do
  service_name = Rails.application.config.active_storage.service
  using_r2 = service_name == :r2 || (Rails.env.development? && Rails.application.credentials.dig(:r2, :bucket))

  if using_r2
    Rails.logger.info "R2 storage configured"
  end
end
