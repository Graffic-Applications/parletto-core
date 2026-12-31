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
  # page preloads forwarded_message: :channel and then this (PCORE-454).
  # The card shows only to a member of that channel, so this also finds the
  # viewer's channels among them in one query, for MessagePresenter's
  # :forwarded_channel_ids (PCORE-455).
  def forwarded_card_options(messages, viewer: current_user)
    channels = messages.filter_map { |message| message.forwarded_message&.channel }
    preload_summary_members(channels)
    channel_ids = channels.map(&:id).uniq
    member_ids = viewer && channel_ids.any? ? viewer.channel_memberships.where(channel_id: channel_ids).pluck(:channel_id) : []
    { forwarded_channel_ids: member_ids.to_set }
  end

  def channel_summary(channel, viewer: current_user)
    {
      id: channel.id,
      name: channel.dm? ? summary_dm_name(channel, viewer) : channel.name,
      kind: channel.dm? ? "direct_message" : channel.kind
    }
  end

  def summary_dm_name(channel, viewer)
    return "#{viewer.shown_name} (you)" if channel.self_dm?

    others = channel.users.reject { |user| user.id == viewer.id }
    return viewer.shown_name if others.empty?

    names = others.first(3).map(&:shown_name).join(", ")
    others.size > 3 ? "#{names}, …" : names
  end
end
