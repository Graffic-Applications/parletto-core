# Removes the files of a deleted message. Runs after MessageDeletionService
# soft-deletes it (OrganizationFileAccess already refuses those files by then).
#
# The message and every earlier version of it (MessageEdit) lose their file
# attachments: the attachment nodes are dropped from the rich text body and
# the embeds are detached. Text and mentions stay, so the tombstone can still
# be shown to its author and the organization owners. Each blob no longer
# embedded anywhere is purged. A blob still embedded in another message (e.g.
# pasted into it) stays for that message.
class PurgeMessageAttachmentsJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  def perform(message)
    return unless message.deleted?

    rich_texts = ActionText::RichText.where(record: message).or(
      ActionText::RichText.where(record_type: "MessageEdit", record_id: message.message_edits.select(:id))
    ).to_a
    return if rich_texts.empty?

    orphans = Message.transaction do
      rich_texts.each { |rich_text| strip_file_attachments(rich_text) }

      embeds = ActiveStorage::Attachment.where(record: rich_texts, name: "embeds")
      blob_ids = embeds.distinct.pluck(:blob_id)
      embeds.delete_all

      # Destroying the records here, in the same transaction, means a file is
      # never unattached (readable by the whole organization) but still there
      ActiveStorage::Blob.where(id: blob_ids).where.missing(:attachments).to_a.each(&:destroy!)
    end

    # Under both storage keys, see config/initializers/active_storage_stripped_keys.rb
    orphans.each(&:delete)
  end

  private

  # File attachments have no inline content; mentions do
  def strip_file_attachments(rich_text)
    return if rich_text.body.blank?

    fragment = rich_text.body.fragment.update do |source|
      source.css(ActionText::Attachment.tag_name).each { |node| node.remove if node["content"].blank? }
    end
    rich_text.update_column(:body, fragment.to_html)
  end
end
