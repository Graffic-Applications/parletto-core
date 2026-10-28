# PCORE-94: until the composer's upload response carried an attachable sgid,
# ActionText couldn't find the blob behind an uploaded file and stored it as a
# remote image, so messages had no embeds and the channel checks on files
# (OrganizationFileAccess) didn't see them. This re-links those attachments:
# each one in a message or message edit gets its blob's attachable sgid and the
# missing embed row.
#
# The blob is found from the old sgid while it is still valid, or else from the
# organizations/:id/files/... key in the attachment's url, within the message's
# organization. Attachments that match no blob are left as they are.
#
# Only the sgid attribute is rewritten and only embed rows are added. Nothing is
# deleted, no record is touched, and running it again changes nothing.
class AttachmentEmbedBackfill
  KEY_PATTERN = %r{organizations/\d+/files/[^/?#"]+}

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
    html = rich_text.read_attribute_before_type_cast(:body).to_s
    fragment = ActionText::Fragment.wrap(html)
    blobs = []
    sgid_changed = false

    fragment.find_all(ActionText::Attachment.tag_name).each do |node|
      next if node["content-type"] == "text/x-mention"

      blob = blob_for(node, organization_id)
      unless blob
        result.unmatched += 1
        next
      end

      blobs << blob
      next if node["sgid"] == blob.attachable_sgid

      node["sgid"] = blob.attachable_sgid
      sgid_changed = true
    end

    embedded_ids = rich_text.embeds_attachments.pluck(:blob_id)
    missing = blobs.uniq.reject { |blob| embedded_ids.include?(blob.id) }
    return false if !sgid_changed && missing.empty?

    ActiveRecord::Base.no_touching do
      ActionText::RichText.transaction do
        rich_text.update_column(:body, fragment.to_html) if sgid_changed
        missing.each do |blob|
          # Identifying or analyzing would download the file by a key it isn't
          # stored under (see FilesController#create), so neither runs on attach
          blob.update_column(:metadata, blob.metadata.merge("identified" => true, "analyzed" => true))
          ActiveStorage::Attachment.create!(name: "embeds", record: rich_text, blob: blob)
        end
      end
    end
    result.attachments += missing.size
    true
  end

  def blob_for(node, organization_id)
    blob = located_blob(node["sgid"]) || keyed_blob(node["url"]) || keyed_blob(node["href"])
    blob if blob&.key&.start_with?("organizations/#{organization_id}/files/")
  end

  def located_blob(sgid)
    return if sgid.blank?

    record = GlobalID::Locator.locate_signed(sgid, for: ActionText::Attachable::LOCATOR_NAME) ||
      GlobalID::Locator.locate_signed(sgid)
    record if record.is_a?(ActiveStorage::Blob)
  rescue ActiveRecord::RecordNotFound, ActiveSupport::MessageVerifier::InvalidSignature
    nil
  end

  def keyed_blob(url)
    key = CGI.unescape(URI(url.to_s).path.to_s)[KEY_PATTERN]
    ActiveStorage::Blob.find_by(key: key) if key
  rescue URI::InvalidURIError
    nil
  end

  def log(message)
    @logger&.call(message)
  end
end
