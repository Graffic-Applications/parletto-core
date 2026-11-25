# Purges files uploaded from the composer that were never sent. A pending
# upload (organizations/:id/files/, embedded nowhere) is left behind when its
# composer is left: drafts don't keep attachments, so switching channel,
# reloading or closing the tab drops it, and so does a crashed upload or a
# server killed while writing one (OrganizationFileUpload cleans up the
# failures it sees itself). The
# composer deletes its own unsent uploads when it can (PendingUploads#discard),
# this catches the rest.
#
# Only uploads that recorded their uploader (FilesController#create) are
# swept. Older unattached files may still be shown by a message the embed
# backfill couldn't link, so they stay.
#
# Scheduled in config/recurring.yml.
class PurgeAbandonedUploadsJob < ApplicationJob
  queue_as :default

  # Long enough that nobody is still writing the message
  MAX_AGE = 24.hours

  def perform
    purged = 0
    candidates.find_each do |blob|
      purged += 1 if purge(blob)
    end

    if purged > 0
      Rails.logger.info "[PurgeAbandonedUploadsJob] Purged #{purged} abandoned uploads"
    end
  end

  private

  # Also under the stripped key ({organization_id}/files/...): the key an
  # upload has while its file is written, kept by a process killed then
  def candidates
    ActiveStorage::Blob
      .where("key LIKE ?", "%/files/%")
      .where(created_at: ...MAX_AGE.ago)
      .where.missing(:attachments)
  end

  def purge(blob)
    return false if blob.metadata["uploaded_by_id"].blank?

    # Checked again under the lock: a message may have embedded it since
    destroyed = blob.with_lock do
      next false if blob.attachments.exists?

      blob.destroy!
      true
    end
    return false unless destroyed

    # Under both storage keys, see config/initializers/active_storage_stripped_keys.rb
    blob.delete
    true
  rescue StandardError => e
    Rails.logger.error "[PurgeAbandonedUploadsJob] Failed to purge blob #{blob.id}: #{e.message}"
    false
  end
end
