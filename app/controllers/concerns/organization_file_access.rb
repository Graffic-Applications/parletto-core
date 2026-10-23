# Who may fetch or delete a file uploaded from the composer. Those files live
# under organizations/:id/files/ and belong to that organization. Once a file
# is embedded in a message (or an earlier version of one), it belongs to that
# message's channel and only channel members may fetch it. Only files not yet
# embedded anywhere (pending composer uploads) may be deleted, so nobody can
# purge an attachment out from under someone else's message.
module OrganizationFileAccess
  extend ActiveSupport::Concern

  private

  def organization_file?(blob, organization)
    blob.key.start_with?("organizations/#{organization.id}/files/")
  end

  def file_readable_by?(blob, user)
    channel_ids = file_channel_ids(blob)
    channel_ids.empty? || user.channel_memberships.exists?(channel_id: channel_ids)
  end

  def file_deletable?(blob)
    !blob.attachments.exists?
  end

  def file_channel_ids(blob)
    rich_texts = ActionText::RichText.where(id: blob.attachments.where(record_type: "ActionText::RichText").select(:record_id))
    message_ids = rich_texts.where(record_type: "Message").select(:record_id)
    edited_message_ids = MessageEdit.where(id: rich_texts.where(record_type: "MessageEdit").select(:record_id)).select(:message_id)

    Message.where(id: message_ids).or(Message.where(id: edited_message_ids)).distinct.pluck(:channel_id)
  end
end
