# The short channel description (id, display name, kind) the dashboard and
# message search show next to a message. A DM is named after its other members.
# The viewer is the current user, or whoever a job is telling (PCORE-217).
module ChannelSummaries
  private

  def channel_summary(channel, viewer: current_user)
    {
      id: channel.id,
      name: channel.dm? ? summary_dm_name(channel, viewer) : channel.name,
      kind: channel.dm? ? "direct_message" : channel.kind
    }
  end

  def summary_dm_name(channel, viewer)
    others = channel.users.reject { |user| user.id == viewer.id }
    return viewer.name if others.empty?

    names = others.first(3).map(&:name).join(", ")
    others.size > 3 ? "#{names}, …" : names
  end
end
