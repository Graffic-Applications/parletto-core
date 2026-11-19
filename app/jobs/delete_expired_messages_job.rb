# Message retention: every night (config/recurring.yml) deletes
# the messages older than the retention period an owner picked in
# Settings → Details. Organizations without one (the default) are never
# touched.
#
# Messages are soft-deleted like a member deleting their own message
# (MessageDeletionService): deleted_at is set, saved entries and link previews
# (with their thumbnails) go and the files are purged by
# PurgeMessageAttachmentsJob. Their reactions are deleted too, with the bot
# feed's log of them.
# Pinned messages are kept. The unread badges that still counted them go down
# (UnreadRetraction) and their users get unread_counts; nothing
# else is broadcast, clients see the deletions on their next load.
#
# Runs in batches, and messages that are already deleted are skipped, so a run
# that stops halfway is finished by the next one.
class DeleteExpiredMessagesJob < ApplicationJob
  queue_as :default

  BATCH_SIZE = 500

  def perform(batch_size: BATCH_SIZE)
    Organization.where.not(message_retention_days: nil).find_each do |organization|
      delete_expired(organization, batch_size)
    rescue StandardError => e
      Rails.logger.error "[DeleteExpiredMessagesJob] Organization #{organization.id}: #{e.message}"
    end
  end

  private

  def delete_expired(organization, batch_size)
    cutoff = organization.message_retention_days.days.ago
    expired = Message.where(channel_id: organization.channels.select(:id))
      .not_deleted
      .where(created_at: ...cutoff)
      .where.missing(:pin)

    deleted = 0
    expired.in_batches(of: batch_size) do |batch|
      ids = batch.pluck(:id)
      unread_retraction = UnreadRetraction.new(Message.where(id: ids))
      Message.transaction do
        unread_retraction.apply!
        Message.where(id: ids).update_all(deleted_at: Time.current)
        Reaction.where(message_id: ids).delete_all
        ReactionEvent.where(message_id: ids).delete_all
        SavedMessage.where(message_id: ids).delete_all
      end
      unread_retraction.broadcast
      # Their link previews purge their thumbnails
      LinkPreview.where(message_id: ids).includes(thumbnail_attachment: :blob).destroy_all
      ActiveJob.perform_all_later(with_files(ids).map { |message| PurgeMessageAttachmentsJob.new(message) })
      deleted += ids.size
    end

    Rails.logger.info "[DeleteExpiredMessagesJob] Organization #{organization.id}: #{deleted} messages older than #{organization.message_retention_days} days deleted" if deleted.positive?
  end

  # The messages whose body, or an earlier version of it, embeds a file
  def with_files(ids)
    embedded = ActiveStorage::Attachment.where(record_type: "ActionText::RichText", name: "embeds").select(:record_id)
    in_body = ActionText::RichText.where(record_type: "Message", record_id: ids, id: embedded).select(:record_id)
    in_edit = MessageEdit.where(message_id: ids)
      .where(id: ActionText::RichText.where(record_type: "MessageEdit", id: embedded).select(:record_id))
      .select(:message_id)
    Message.where(id: in_body).or(Message.where(id: in_edit)).to_a
  end
end
