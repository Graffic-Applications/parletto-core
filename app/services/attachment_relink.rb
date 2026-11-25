# Finds the blob behind each file attachment in a message's rich text and
# gives the attachment that blob's attachable sgid, so ActionText embeds it.
#
# An attachment's sgid stops verifying when it was signed by an older composer
# (see AttachmentEmbedBackfill) or under another SECRET_KEY_BASE, e.g. after a
# backup is restored on a new server. ActionText would then drop the blob from
# the embeds on the next save and purge it. So the blob is found from the sgid
# while it still verifies, or else from the organizations/:id/files/... key in
# the attachment's url, within the message's organization.
#
# A node that still matches nothing but names a blob the rich text already
# embeds (by key, or by filename and size) keeps that blob. Other nodes are
# left as they are. Mentions are skipped.
class AttachmentRelink
  KEY_PATTERN = %r{organizations/\d+/files/[^/?#"]+}

  Result = Struct.new(:fragment, :blobs, :unmatched, :changed, keyword_init: true) do
    def html
      fragment.to_html
    end
  end

  # embedded_blobs: what the rich text embeds now, kept for any node naming one
  def self.relink(html, organization_id:, embedded_blobs: [])
    new(organization_id: organization_id, embedded_blobs: embedded_blobs).relink(html)
  end

  # Before a relinked blob is attached: identifying or analyzing it would
  # download the file by a key it may not be stored under (see
  # OrganizationFileUpload), so neither runs on attach
  def self.skip_analysis(blob)
    return if blob.metadata["identified"] && blob.metadata["analyzed"]

    blob.update_column(:metadata, blob.metadata.merge("identified" => true, "analyzed" => true))
  end

  def initialize(organization_id:, embedded_blobs: [])
    @organization_id = organization_id
    @embedded_blobs = embedded_blobs
  end

  def relink(html)
    fragment = ActionText::Fragment.wrap(html)
    result = Result.new(fragment: fragment, blobs: [], unmatched: 0, changed: false)

    fragment.find_all(ActionText::Attachment.tag_name).each do |node|
      next if node["content-type"] == "text/x-mention"

      blob = blob_for(node) || embedded_blob_for(node)
      unless blob
        result.unmatched += 1
        next
      end

      result.blobs << blob
      next if node["sgid"] == blob.attachable_sgid

      node["sgid"] = blob.attachable_sgid
      result.changed = true
    end

    result.blobs.uniq!
    result
  end

  def blob_for(node)
    blob = located_blob(node["sgid"]) || keyed_blob(node["url"]) || keyed_blob(node["href"])
    blob if blob&.key&.start_with?("organizations/#{@organization_id}/files/")
  end

  private

  def located_blob(sgid)
    return if sgid.blank?

    record = GlobalID::Locator.locate_signed(sgid, for: ActionText::Attachable::LOCATOR_NAME) ||
      GlobalID::Locator.locate_signed(sgid)
    record if record.is_a?(ActiveStorage::Blob)
  rescue ActiveRecord::RecordNotFound, ActiveSupport::MessageVerifier::InvalidSignature
    nil
  end

  def keyed_blob(url)
    key = key_in(url)
    ActiveStorage::Blob.find_by(key: key) if key
  end

  def key_in(url)
    CGI.unescape(URI(url.to_s).path.to_s)[KEY_PATTERN]
  rescue URI::InvalidURIError
    nil
  end

  def embedded_blob_for(node)
    return if @embedded_blobs.empty?

    keys = [ key_in(node["url"]), key_in(node["href"]) ].compact
    @embedded_blobs.find { |blob| keys.include?(blob.key) } ||
      @embedded_blobs.find do |blob|
        node["filename"].present? && blob.filename.to_s == node["filename"] && blob.byte_size.to_s == node["filesize"].to_s
      end
  end
end
