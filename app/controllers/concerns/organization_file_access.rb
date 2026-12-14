# Who may fetch or delete a file uploaded from the composer. Those files live
# under organizations/:id/files/ and belong to that organization. Once a file
# is embedded in a message (or an earlier version of one), it belongs to that
# message's channel and only those who can read that channel may fetch it. Deleting the
# message makes it unreadable, then PurgeMessageAttachmentsJob purges it. Only files not yet
# embedded anywhere (pending composer uploads) may be deleted, and only by the
# user who uploaded them, so nobody can purge an attachment out from under
# someone else's message or draft.
module OrganizationFileAccess
  extend ActiveSupport::Concern

  private

  def organization_file?(blob, organization)
    blob.key.start_with?("organizations/#{organization.id}/files/")
  end

  # A pending upload (embedded nowhere) is readable by the organization. Once
  # embedded, only those who can read a channel with a live (not deleted)
  # message embedding it may read it, so a file left only in deleted messages
  # is unreadable even before PurgeMessageAttachmentsJob removes it. Reading a
  # channel is Channel#visible_to?: its members, and for a public channel any
  # member of its organization who isn't a guest (the channel preview).
  def file_readable_by?(blob, user)
    return true unless blob.attachments.exists?

    channel_ids = file_channel_ids(blob)
    return false if channel_ids.empty?
    return true if user.channel_memberships.exists?(channel_id: channel_ids)

    Channel.public_channels.where(id: channel_ids)
      .where(organization_id: user.organization_memberships.where.not(role: "guest").select(:organization_id))
      .exists?
  end

  # Uploads from before the uploader was recorded have no owner and stay
  def file_deletable_by?(blob, user)
    blob.metadata["uploaded_by_id"].to_s == user.id.to_s && !blob.attachments.exists?
  end

  def file_channel_ids(blob)
    rich_texts = ActionText::RichText.where(id: blob.attachments.where(record_type: "ActionText::RichText").select(:record_id))
    message_ids = rich_texts.where(record_type: "Message").select(:record_id)
    edited_message_ids = MessageEdit.where(id: rich_texts.where(record_type: "MessageEdit").select(:record_id)).select(:message_id)

    Message.not_deleted.where(id: message_ids).or(Message.not_deleted.where(id: edited_message_ids)).distinct.pluck(:channel_id)
  end
end
