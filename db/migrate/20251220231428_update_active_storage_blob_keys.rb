class UpdateActiveStorageBlobKeys < ActiveRecord::Migration[8.1]
  def up
    # Update user photo keys: add "users/" prefix if missing
    # Pattern: {user_id}/photos/... -> users/{user_id}/photos/...
    ActiveStorage::Blob.joins("INNER JOIN active_storage_attachments ON active_storage_attachments.blob_id = active_storage_blobs.id")
                       .where("active_storage_attachments.record_type = ? AND active_storage_attachments.name = ?", "User", "photo")
                       .where("active_storage_blobs.key NOT LIKE ?", "users/%")
                       .find_each do |blob|
      old_key = blob.key
      # Extract user_id from key pattern like "8/photos/..."
      match = old_key.match(/^(\d+)\/photos\//)
      if match
        new_key = "users/#{old_key}"

        # Check if new key already exists (shouldn't happen, but be safe)
        unless ActiveStorage::Blob.exists?(key: new_key)
          blob.update_column(:key, new_key)
          Rails.logger.info "Updated user photo key: #{old_key} -> #{new_key}"
        else
          Rails.logger.warn "Skipped user photo key update (conflict): #{old_key} -> #{new_key}"
        end
      end
    end

    # Update organization file keys: add "organizations/" prefix if missing
    # Pattern: {org_id}/files/... -> organizations/{org_id}/files/...
    ActiveStorage::Blob.where("key NOT LIKE ?", "organizations/%")
                       .find_each do |blob|
      old_key = blob.key
      # Extract org_id from key pattern like "3/files/..."
      match = old_key.match(/^(\d+)\/files\//)
      if match
        new_key = "organizations/#{old_key}"

        # Check if new key already exists
        unless ActiveStorage::Blob.exists?(key: new_key)
          blob.update_column(:key, new_key)
          Rails.logger.info "Updated org file key: #{old_key} -> #{new_key}"
        else
          Rails.logger.warn "Skipped org file key update (conflict): #{old_key} -> #{new_key}"
        end
      end
    end

    # Update organization icon keys: add "organizations/" prefix if missing
    # Pattern: {org_id}/icons/... -> organizations/{org_id}/icons/...
    ActiveStorage::Blob.joins("INNER JOIN active_storage_attachments ON active_storage_attachments.blob_id = active_storage_blobs.id")
                       .where("active_storage_attachments.record_type = ? AND active_storage_attachments.name = ?", "Organization", "icon")
                       .where("active_storage_blobs.key NOT LIKE ?", "organizations/%")
                       .find_each do |blob|
      old_key = blob.key
      # Extract org_id from key pattern like "3/icons/..."
      match = old_key.match(/^(\d+)\/icons\//)
      if match
        new_key = "organizations/#{old_key}"

        # Check if new key already exists
        unless ActiveStorage::Blob.exists?(key: new_key)
          blob.update_column(:key, new_key)
          Rails.logger.info "Updated org icon key: #{old_key} -> #{new_key}"
        else
          Rails.logger.warn "Skipped org icon key update (conflict): #{old_key} -> #{new_key}"
        end
      end
    end
  end

  def down
    # Reverse the migration: remove prefixes
    # users/{user_id}/photos/... -> {user_id}/photos/...
    ActiveStorage::Blob.where("key LIKE ?", "users/%/photos/%")
                       .find_each do |blob|
      old_key = blob.key
      new_key = old_key.sub(/^users\//, "")

      unless ActiveStorage::Blob.exists?(key: new_key)
        blob.update_column(:key, new_key)
        Rails.logger.info "Reverted user photo key: #{old_key} -> #{new_key}"
      end
    end

    # organizations/{org_id}/files/... -> {org_id}/files/...
    ActiveStorage::Blob.where("key LIKE ?", "organizations/%/files/%")
                       .find_each do |blob|
      old_key = blob.key
      new_key = old_key.sub(/^organizations\//, "")

      unless ActiveStorage::Blob.exists?(key: new_key)
        blob.update_column(:key, new_key)
        Rails.logger.info "Reverted org file key: #{old_key} -> #{new_key}"
      end
    end

    # organizations/{org_id}/icons/... -> {org_id}/icons/...
    ActiveStorage::Blob.where("key LIKE ?", "organizations/%/icons/%")
                       .find_each do |blob|
      old_key = blob.key
      new_key = old_key.sub(/^organizations\//, "")

      unless ActiveStorage::Blob.exists?(key: new_key)
        blob.update_column(:key, new_key)
        Rails.logger.info "Reverted org icon key: #{old_key} -> #{new_key}"
      end
    end
  end
end
