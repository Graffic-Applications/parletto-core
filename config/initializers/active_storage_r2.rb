# Cloudflare R2 Compatibility Notes for Active Storage
#
# The AWS SDK for Ruby v1.178.0+ defaults to CRC32 checksums for S3 uploads,
# which conflicts with R2's S3 compatibility layer that doesn't support
# multiple checksums.
#
# This is handled via storage.yml configuration:
# - request_checksum_calculation: when_required
# - response_checksum_validation: when_required
#
# These settings tell the AWS SDK to only calculate/validate checksums when
# explicitly required, preventing the automatic CRC32 checksums that conflict
# with the MD5 checksum Active Storage already sends.
#
# Only log when the r2 service is actually selected (see config/environments),
# so local-disk installs don't see R2 in their boot logs.

if Rails.application.config.active_storage.service&.to_sym == :r2 && Rails.logger
  Rails.logger.info "[R2] Active Storage configured for R2 compatibility via storage.yml"
end
