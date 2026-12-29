# The other channel events Slack narrates, as system lines in the channel
# in the actor's name (PCORE-531): "Ada left #general", "Ada renamed the
# channel from #old to #new", "Ada set the channel description: …" and
# "Ada archived this channel", and "Ada pinned a message to this channel"
# (PCORE-640). Posted through JoinMessages.post_line, so
# they follow the join line's rules: no unread, mention or notification,
# never searched, no replies or reactions, and none when the organization's
# join_messages_enabled is off, in a DM (but for the pin line) or by a bot.
module ChannelEventMessages
  module_function

  # The longest description quoted in its line
  DESCRIPTION_LIMIT = 200

  # After +user+ left: the people still in it see the line
  def left(user:, channel:)
    JoinMessages.post_line(user: user, channel: channel, kind: Message::SYSTEM_LEAVE_KIND,
      text: "#{user.name} left ##{channel.name}")
  end

  # After +user+ took +removed_user+ out of it ("Remove from channel")
  def removed(user:, channel:, removed_user:)
    JoinMessages.post_line(user: user, channel: channel, kind: Message::SYSTEM_REMOVE_KIND,
      text: "#{user.name} removed #{removed_user.name} from ##{channel.name}")
  end

  # After an update saved +channel+: a line for a new name and one for a
  # new or cleared description, each only if it changed
  def updated(user:, channel:)
    lines = []
    if channel.saved_change_to_name?
      old_name, new_name = channel.saved_change_to_name
      lines << JoinMessages.post_line(user: user, channel: channel, kind: Message::SYSTEM_RENAME_KIND,
        text: "#{user.name} renamed the channel from ##{old_name} to ##{new_name}")
    end
    if channel.saved_change_to_description?
      lines << JoinMessages.post_line(user: user, channel: channel, kind: Message::SYSTEM_DESCRIPTION_KIND,
        text: description_text(user, channel.description))
    end
    lines.compact
  end

  # After archiving: the line goes in the channel that now takes no posts
  def archived(user:, channel:)
    JoinMessages.post_line(user: user, channel: channel, kind: Message::SYSTEM_ARCHIVE_KIND,
      text: "#{user.name} archived this channel", archived: true)
  end

  # After "Change to a private channel": only its members see the line
  def made_private(user:, channel:)
    JoinMessages.post_line(user: user, channel: channel, kind: Message::SYSTEM_PRIVATE_KIND,
      text: "#{user.name} made this channel private")
  end

  # After "Convert to a private channel" on a group DM: the channel's
  # first line, seen by everyone who was in the conversation
  def converted(user:, channel:)
    JoinMessages.post_line(user: user, channel: channel, kind: Message::SYSTEM_CONVERTED_KIND,
      text: "#{user.name} converted this group message to ##{channel.name}")
  end

  def unarchived(user:, channel:)
    JoinMessages.post_line(user: user, channel: channel, kind: Message::SYSTEM_UNARCHIVE_KIND,
      text: "#{user.name} unarchived this channel")
  end

  # After +user+ pinned a message. Unlike the others this line goes in a DM
  # too, as in Slack; unpinning posts none.
  def pinned(user:, channel:)
    place = channel.dm? ? "this conversation" : "this channel"
    JoinMessages.post_line(user: user, channel: channel, kind: Message::SYSTEM_PIN_KIND,
      text: "#{user.name} pinned a message to #{place}", in_dm: true)
  end

  def description_text(user, description)
    return "#{user.name} removed the channel description" if description.blank?

    "#{user.name} set the channel description: #{description.squish.truncate(DESCRIPTION_LIMIT, omission: "…")}"
  end
end
