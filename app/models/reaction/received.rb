# The Reactions filter of the Activity view: reactions someone else (a bot
# too) added to the user's own live messages in the channels and DMs they can
# search (Message.searchable_channels: their own, in this organization,
# archived ones too), newest first. An app's message is nobody's, so its
# reactions are not listed.
#
# The query walks the user's messages (index on messages.user_id) and their
# reactions (index on reactions.message_id), so it needs no index of its own.
class Reaction::Received
  def self.call(user:, organization:)
    # Loaded and passed as an IN list, as in Message::SharedFiles, so the query
    # isn't prepared with a generic plan
    channel_ids = Message.searchable_channels(user: user, organization: organization).ids
    return Reaction.none if channel_ids.empty?

    Reaction
      .joins(:message)
      .where(messages: { user_id: user.id, app_name: nil, deleted_at: nil, channel_id: channel_ids })
      .where.not(user_id: user.id)
      .order(created_at: :desc, id: :desc)
  end
end
