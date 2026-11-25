# Until the composer's upload response carried an attachable sgid,
# ActionText couldn't find the blob behind an uploaded file and stored it as a
# remote image, so messages had no embeds and the channel checks on files
# (OrganizationFileAccess) didn't see them. This re-links those attachments:
# each one in a message or message edit gets its blob's attachable sgid and the
# missing embed row.
#
# AttachmentRelink finds each blob: from the old sgid while it is still valid,
# or else from the organizations/:id/files/... key in the attachment's url,
# within the message's organization. Attachments that match no blob are left
# as they are.
#
# Only the sgid attribute is rewritten and only embed rows are added. Nothing is
# deleted, no record is touched, and running it again changes nothing.
class AttachmentEmbedBackfill
  Result = Struct.new(:rich_texts, :attachments, :unmatched, keyword_init: true)

  def self.run(logger: nil)
    new(logger: logger).run
  end

  def initialize(logger: nil)
    @logger = logger
  end

  def run
    result = Result.new(rich_texts: 0, attachments: 0, unmatched: 0)

    rich_texts.find_each do |rich_text|
      organization_id = organization_id_for(rich_text)
      next unless organization_id

      relinked = relink(rich_text, organization_id, result)
      result.rich_texts += 1 if relinked
    end

    log "Relinked #{result.attachments} #{"attachment".pluralize(result.attachments)} " \
      "in #{result.rich_texts} #{"rich text".pluralize(result.rich_texts)} " \
      "(#{result.unmatched} #{"attachment".pluralize(result.unmatched)} matched no file)"
    result
  end

  private

  def rich_texts
    ActionText::RichText.where(record_type: %w[Message MessageEdit])
      .where("body LIKE ?", "%<action-text-attachment%")
  end

  def organization_id_for(rich_text)
    message = rich_text.record_type == "MessageEdit" ? MessageEdit.find_by(id: rich_text.record_id)&.message : rich_text.record
    message&.channel&.organization_id
  end

  # Returns whether anything changed for this rich text
  def relink(rich_text, organization_id, result)
    relinked = AttachmentRelink.relink(rich_text.read_attribute_before_type_cast(:body).to_s,
      organization_id: organization_id)
    result.unmatched += relinked.unmatched

    embedded_ids = rich_text.embeds_attachments.pluck(:blob_id)
    missing = relinked.blobs.reject { |blob| embedded_ids.include?(blob.id) }
    return false if !relinked.changed && missing.empty?

    ActiveRecord::Base.no_touching do
      ActionText::RichText.transaction do
        # Its column, not body=, so RichTextAttachmentRelink doesn't run again
        rich_text.update_column(:body, relinked.html) if relinked.changed
        missing.each do |blob|
          AttachmentRelink.skip_analysis(blob)
          ActiveStorage::Attachment.create!(name: "embeds", record: rich_text, blob: blob)
        end
      end
    end
    result.attachments += missing.size
    true
  end

  def log(message)
    @logger&.call(message)
  end
end
