# The Files page: the files embedded in live messages in the channels and DMs
# a user can search (Message.searchable_channels: their own, in this
# organization, archived ones too), newest share first. Only a message's
# current content counts, so a file left only in an earlier version of an
# edited message, or in a deleted message, is not listed.
#
# Each row is an ActiveStorage::Attachment (name "embeds", on the message's
# rich text) with its message's id as `message_id`. The page walks the
# embeds index (record_type, name, id) backwards and joins the rich text and
# the message by primary key, so it reads only as many attachments as it takes to fill a page,
# never every message in the user's channels. The cursor is the last
# attachment's id. A file added to a message by an edit is shared when the
# edit was saved, and so is listed by that.
class Message::SharedFiles
  TYPES = %w[images video audio documents].freeze
  MEDIA_PREFIXES = { "images" => "image/", "video" => "video/", "audio" => "audio/" }.freeze

  # `channel_id` narrows to one of the user's channels (any other finds
  # nothing), `author_id` to the files a person shared (an app's messages are
  # nobody's), `type` to one of TYPES (documents: anything that isn't an
  # image, video or audio). `before` is the attachment id to continue after.
  def self.call(user:, organization:, channel_id: nil, author_id: nil, type: nil, before: nil, limit: nil)
    channels = Message.searchable_channels(user: user, organization: organization)
    channels = channels.where(id: channel_id) if channel_id
    # Loaded and passed as an IN list, as in Message.search, so the query isn't
    # prepared with a generic plan
    channel_ids = channels.ids
    return ActiveStorage::Attachment.none if channel_ids.empty?

    attachments = ActiveStorage::Attachment.arel_table
    messages = Message.arel_table
    files = ActiveStorage::Attachment
      .select(attachments[Arel.star], messages[:id].as("message_id"))
      .joins("INNER JOIN action_text_rich_texts ON action_text_rich_texts.id = active_storage_attachments.record_id")
      .joins("INNER JOIN messages ON messages.id = action_text_rich_texts.record_id")
      .where(record_type: "ActionText::RichText", name: "embeds")
      .where(action_text_rich_texts: { record_type: "Message", name: "content" })
      .where(messages: { deleted_at: nil })
      .where(messages[:channel_id].in(channel_ids))
      .order(id: :desc)
    files = files.where(messages: { user_id: author_id, app_name: nil }) if author_id
    files = by_type(files, type) if type
    files = files.where(attachments[:id].lt(before)) if before
    limit ? files.limit(limit) : files
  end

  def self.by_type(files, type)
    blobs = ActiveStorage::Blob.arel_table
    files = files.joins(:blob)
    if (prefix = MEDIA_PREFIXES[type])
      files.where(blobs[:content_type].matches("#{prefix}%"))
    else
      media = MEDIA_PREFIXES.values.map { |media_prefix| blobs[:content_type].matches("#{media_prefix}%") }.reduce(:or)
      files.where(blobs[:content_type].eq(nil).or(media.not))
    end
  end
  private_class_method :by_type
end
