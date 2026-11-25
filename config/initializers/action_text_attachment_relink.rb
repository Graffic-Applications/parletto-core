# ActionText sets a rich text's embeds from the blobs its attachment sgids
# locate, and purges the blobs that drop out. An sgid signed under another
# SECRET_KEY_BASE (a backup restored on a new server) locates nothing, so
# re-saving the same body, as an edit does, purged every file in it
# (PCORE-547). Before that, the attachments of a message or edit are re-signed
# from their blob (see AttachmentRelink), so a file the body still names stays.
module RichTextAttachmentRelink
  extend ActiveSupport::Concern

  included do
    # Ahead of ActionText's own before_validation, which sets the embeds
    before_validation :relink_attachments, prepend: true
  end

  # Also called by MessageEditService: an edit that resends the same body
  # leaves the rich text unchanged, so it isn't validated, and its sgids
  # should verify again after it
  def relink_attachments
    return unless body.present?

    organization_id = attachment_organization_id
    return unless organization_id

    relinked = AttachmentRelink.relink(body.to_html, organization_id: organization_id,
      embedded_blobs: new_record? ? [] : embeds_blobs.to_a)
    return unless relinked.changed

    relinked.blobs.each { |blob| AttachmentRelink.skip_analysis(blob) }
    self.body = relinked.html
  end

  private

  def attachment_organization_id
    message = case record
    when Message then record
    when MessageEdit then record.message
    end
    message&.channel&.organization_id
  end
end

ActiveSupport.on_load(:action_text_rich_text) { include RichTextAttachmentRelink }
