# "Bo joined #General": the line posted in each channel someone joins, as
# in Slack, so the people already there see teammates arrive (PCORE-528).
# A system message (Message#system?): written by the joiner, it reaches
# everyone live as a "system_message" broadcast but counts as no unread,
# mention or notification, and is never searched.
#
# Owners turn it off with the organization's join_messages_enabled. DMs,
# archived channels and bots get none, nor does a Slack or JSON import.
module JoinMessages
  module_function

  # Posts the line in each of +channels+, returning the messages posted
  def post(user:, channels:)
    return [] if user.bot?

    Array(channels).filter_map do |channel|
      next unless postable_in?(channel)

      message = channel.messages.create(user: user, kind: Message::SYSTEM_JOIN_KIND,
        content: ERB::Util.html_escape(text_for(user, channel)))
      next unless message.persisted?

      MessageNotificationService.broadcast(message: message, organization: channel.organization)
      message
    end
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

  def postable_in?(channel)
    !channel.dm? && !channel.archived? && !channel.deleted? && channel.organization.join_messages_enabled?
  end

  # The Members page, owners only, refetches its list
  def broadcast_members_changed(organization)
    payload = { type: "members_changed", organization_id: organization.id }
    organization.owners.find_each { |owner| NotificationBroadcaster.deliver(user: owner, payload: payload) }
  end
end
