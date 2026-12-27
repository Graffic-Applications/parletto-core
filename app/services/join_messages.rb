# "Bo joined #General": the line posted in each channel someone joins, as
# in Slack, so the people already there see teammates arrive (PCORE-528).
# A system message (Message#system?): written by the joiner, it reaches
# everyone live as a "system_message" broadcast but counts as no unread,
# mention or notification, and is never searched.
#
# Owners turn it off with the organization's join_messages_enabled, and a
# channel's owners or creator turn the join and leave lines off in that
# channel with its join_leave_messages_enabled (PCORE-825). DMs,
# archived channels and bots get none, nor does a Slack or JSON import.
# The same toggle and rules cover the other channel events
# (ChannelEventMessages: left, renamed, description, archived, pinned).
module JoinMessages
  module_function

  # The lines a channel's join_leave_messages_enabled turns off. The others
  # (renamed, description, pinned...) still post, as in Slack.
  JOIN_LEAVE_KINDS = [ Message::SYSTEM_JOIN_KIND, Message::SYSTEM_LEAVE_KIND ].freeze

  # Posts the line in each of +channels+, returning the messages posted
  def post(user:, channels:)
    Array(channels).filter_map do |channel|
      post_line(user: user, channel: channel, kind: Message::SYSTEM_JOIN_KIND, text: text_for(user, channel))
    end
  end

  # Posts one system line of +kind+ in +channel+ in +user+'s name, or none
  # (nil) where lines aren't posted. Shared with ChannelEventMessages, so
  # each kind gets the same broadcast and rules. An archived channel takes
  # one only when +archived+ says the line is about archiving it, and a DM
  # only when +in_dm+ allows it (the pin line).
  def post_line(user:, channel:, kind:, text:, archived: false, in_dm: false)
    return if user.bot? || !postable_in?(channel, archived: archived, in_dm: in_dm)
    return if JOIN_LEAVE_KINDS.include?(kind) && !channel.join_leave_messages_enabled?

    message = channel.messages.create(user: user, kind: kind, content: ERB::Util.html_escape(text))
    return unless message.persisted?

    MessageNotificationService.broadcast(message: message, organization: channel.organization)
    message
  end

  # After joining +organization+: a line in each channel they came into
  # with it (General, the default channels, or a guest's chosen ones), and
  # its owners' Members page moves them out of Pending
  def post_organization_join(user:, organization:)
    channels = organization.channels.where(id: user.channel_memberships.select(:channel_id))
      .order(:created_at, :id).to_a
    post(user: user, channels: channels)
    broadcast_members_changed(organization)
  end

  def text_for(user, channel)
    "#{user.name} joined ##{channel.name}"
  end

  def postable_in?(channel, archived: false, in_dm: false)
    (in_dm || !channel.dm?) &&(archived || !channel.archived?) && !channel.deleted? && channel.organization.join_messages_enabled?
  end

  # The Members page, owners only, refetches its list
  def broadcast_members_changed(organization)
    payload = { type: "members_changed", organization_id: organization.id }
    organization.owners.find_each { |owner| NotificationBroadcaster.deliver(user: owner, payload: payload) }
  end
end
