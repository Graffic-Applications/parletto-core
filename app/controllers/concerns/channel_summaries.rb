# The short channel description (id, display name, kind) the dashboard and
# message search show next to a message. A DM is named after its other members.
# The viewer is the current user, or whoever a job is telling.
module ChannelSummaries
  private

  # channel_summary reads the members of DMs only. Preloading channel: :users
  # loads every member of every channel, 200 rows for a big one (PCORE-452).
  # Separate loads give the same DM as separate objects, and each needs its
  # members, so it dedupes by object, not by id (PCORE-453).
  def preload_summary_members(channels)
    dms = channels.select(&:dm?).uniq(&:object_id)
    ActiveRecord::Associations::Preloader.new(records: dms, associations: :users).call if dms.any?
  end

  # A forward's card names the original's channel (MessagePresenter), so a
  # page preloads forwarded_message: :channel and then this (PCORE-454)
  def preload_forwarded_summary_members(messages)
    preload_summary_members(messages.filter_map { |message| message.forwarded_message&.channel })
  end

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
