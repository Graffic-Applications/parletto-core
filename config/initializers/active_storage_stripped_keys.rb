# Uploads to R2 are stored without the "organizations/" or "users/" prefix of
# their database key, because the asset Worker reads them that way (see
# FilesController#create and PresignedUrlService.storage_key_for). Blob#delete
# only removes the database key, so purging a blob (deleting a message, a
# pending upload or a whole organization) would leave the stored file behind.
# Delete it under the stripped key as well.
module StrippedKeyBlobDeletion
  def delete
    super
    stripped = key.sub(%r{\A(?:organizations|users)/}, "")
    service.delete(stripped) unless stripped == key
  end
end

ActiveSupport.on_load(:active_storage_blob) do
  prepend StrippedKeyBlobDeletion
end
