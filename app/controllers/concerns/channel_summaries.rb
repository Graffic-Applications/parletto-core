# The short channel description (id, display name, kind) the dashboard and
# message search show next to a message. A DM is named after its other members.
module ChannelSummaries
  private

  def channel_summary(channel)
    {
      id: channel.id,
      name: channel.dm? ? dm_display_name(channel) : channel.name,
      kind: channel.dm? ? "direct_message" : channel.kind
    }
  end

  def dm_display_name(channel)
    others = channel.users.reject { |user| user.id == current_user.id }
    return current_user.name if others.empty?

    names = others.first(3).map(&:name).join(", ")
    others.size > 3 ? "#{names}, …" : names
  end
end
