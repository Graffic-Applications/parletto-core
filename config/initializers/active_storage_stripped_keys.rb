# Uploads to R2 are stored without the "organizations/" or "users/" prefix of
# their database key, because the asset Worker reads them that way (see
# FilesController#create, ActiveStorageUploadService and
# PresignedUrlService.storage_key_for). Local disk installs store them the same
# way. Stock Active Storage only knows the database key, so teach it the
# stripped one.
module StrippedStorageKey
  PREFIX = %r{\A(?:organizations|users)/}

  # The key the file is stored under, or the key itself when it has no prefix.
  def self.for(key)
    key.sub(PREFIX, "")
  end
end

# Blob#delete only removes the database key, so purging a blob (deleting a
# message, a pending upload or a whole organization) would leave the stored
# file behind. Delete it under the stripped key as well.
module StrippedKeyBlobDeletion
  def delete
    super
    stripped = StrippedStorageKey.for(key)
    service.delete(stripped) unless stripped == key
  end
end

# Reads go through the service by database key: Blob#download, #download_chunk
# and #open (and so ActiveStorage::AnalyzeJob and variants). Read the stripped
# key first, and fall back to the database key for files stored under it.
module StrippedKeyServiceReads
  def download(key, &block)
    with_stripped_key(key) { |candidate| super(candidate, &block) }
  end

  def download_chunk(key, range)
    with_stripped_key(key) { |candidate| super(candidate, range) }
  end

  private

  def with_stripped_key(key)
    stripped = StrippedStorageKey.for(key)
    return yield(key) if stripped == key

    begin
      yield stripped
    rescue ActiveStorage::FileNotFoundError
      yield key
    end
  end
end

ActiveSupport.on_load(:active_storage_blob) do
  prepend StrippedKeyBlobDeletion
end

require "active_storage/service/disk_service"
require "active_storage/service/s3_service"
ActiveStorage::Service::DiskService.prepend StrippedKeyServiceReads
ActiveStorage::Service::S3Service.prepend StrippedKeyServiceReads
