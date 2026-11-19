# Deleting messages takes them off the badges that counted them.
# Counts are plain numbers, so who had a message counted is worked out again
# from the rules that bumped them:
#
# - ChannelMembership#unread_count, for a message in the channel's timeline
#   (UnreadTracker): everyone but its author whose read point is before it,
#   unless they muted the channel and aren't mentioned. For a reply only in
#   its thread (ThreadReplyService): those it mentions with an unmuted
#   participation not read since.
# - ThreadParticipation#unread_count, for any reply (UnreadTracker and
#   ThreadReplyService): everyone but its author with a participation not
#   read since, unless they muted it and aren't mentioned. Opening the thread
#   takes the replies the channel's count holds off it too (channel_count),
#   so it goes down with it.
#
# Counts never go below 0. Run apply! before the messages are marked deleted
# (who wrote earlier in a thread leaves deleted replies out), then broadcast
# once that is committed.
class UnreadRetraction
  def initialize(messages)
    @messages = messages.to_a
  end

  def apply!
    return self if @messages.empty?

    # One UPDATE for each amount, however many members it comes off for
    [ channel_decrements, thread_decrements ].each do |decrements|
      decrements.group_by(&:last).each do |count, pairs|
        decrement(pairs.first.first.class, pairs.map { |record, _| record.id }, count)
      end
    end
    self
  end

  # Only to those the channel still broadcasts to: not someone since removed
  # from the organization
  def broadcast
    return if @messages.empty?

    self.class.broadcast(**targets)
  end

  # Whose counts broadcast sends, as ids MessageFanoutJob can carry:
  # channel_users is [channel id, user ids] whose channel badge went down,
  # participations [channel id, participation ids] whose thread count did
  def targets
    {
      channel_users: channel_decrements.group_by { |membership, _| membership.channel_id }
        .map { |channel_id, pairs| [ channel_id, pairs.map { |membership, _| membership.user_id } ] },
      participations: thread_decrements.map(&:first).group_by { |participation| root_channel_ids[participation.root_message_id] }
        .map { |channel_id, list| [ channel_id, list.map(&:id) ] }
    }
  end

  # Fresh unread_counts to each of +channel_users+, then each participation's
  # thread_unread_counts to its user, from a fixed number of queries per
  # channel and batch of people. Everything is read before the first
  # broadcast: a query after it waits on Solid Cable's writer thread.
  def self.broadcast(channel_users:, participations:)
    channel_ids = (channel_users.map(&:first) + participations.map(&:first)).uniq
    channels = Channel.where(id: channel_ids).index_by(&:id)

    users = channel_users.flat_map { |channel_id, user_ids| recipients(channels[channel_id], user_ids) }.uniq
    payloads = users.each_slice(1000).reduce({}) { |all, slice| all.merge(User.unread_counts_payloads(slice)) }

    by_id = ThreadParticipation.where(id: participations.flat_map(&:last)).index_by(&:id)
    thread_counts = participations.flat_map do |channel_id, ids|
      listed = by_id.values_at(*ids).compact
      recipients(channels[channel_id], listed.map(&:user_id)).flat_map do |user|
        listed.select { |participation| participation.user_id == user.id }.map do |participation|
          [ user, {
            type: "thread_unread_counts",
            root_message_id: participation.root_message_id,
            unread_count: participation.unread_count,
            channel_id: channel_id
          } ]
        end
      end
    end

    users.each { |user| NotificationBroadcaster.deliver(user: user, payload: payloads.fetch(user.id)) }
    thread_counts.each { |user, payload| NotificationBroadcaster.deliver(user: user, payload: payload) }
  end

  # Those of +user_ids+ the channel broadcasts to: not someone since removed
  # from the organization
  def self.recipients(channel, user_ids)
    return [] if channel.nil? || user_ids.empty?

    channel.broadcast_recipients.where(User.arel_table[:id].in(user_ids.map { |id| Integer(id) })).to_a
  end
  private_class_method :recipients

  # How many of the messages the membership's channel badge counts. Marking
  # a thread read takes these off it: a thread's own count also
  # holds replies the channel never counted, like those in a thread someone
  # (or a bot) only opened.
  def channel_count(membership)
    @messages.count { |message| on_channel_badge?(message, membership) }
  end

  private

  def root_channel_ids
    @root_channel_ids ||= replies.to_h { |reply| [ reply.thread_root_id, reply.channel_id ] }
  end

  def decrement(model, ids, count)
    model.where(model.arel_table[:id].in(ids))
      .update_all([ "unread_count = CASE WHEN unread_count > ? THEN unread_count - ? ELSE 0 END", count, count ])
  end

  def channel_decrements
    @channel_decrements ||= begin
      by_channel = @messages.group_by(&:channel_id)
      ChannelMembership.where(channel_id: by_channel.keys).where("unread_count > 0").to_a.filter_map do |membership|
        count = by_channel[membership.channel_id].count { |message| on_channel_badge?(message, membership) }
        [ membership, count ] if count.positive?
      end
    end
  end

  def thread_decrements
    @thread_decrements ||= begin
      by_root = replies.group_by(&:thread_root_id)
      participations.values.select { |participation| participation.unread_count.positive? }.filter_map do |participation|
        count = by_root[participation.root_message_id].count { |reply| on_thread_badge?(reply, participation) }
        [ participation, count ] if count.positive?
      end
    end
  end

  def on_channel_badge?(message, membership)
    user_id = membership.user_id
    return false if own?(message, user_id) || !after?(message, membership.last_read_at)
    return !membership.muted? || mentioned?(message, user_id) if message.in_channel_timeline?

    participation = participations[[ message.thread_root_id, user_id ]]
    participation.present? && !participation.muted && after?(message, participation.last_read_at) &&
      mentioned?(message, user_id)
  end

  def on_thread_badge?(reply, participation)
    user_id = participation.user_id
    !own?(reply, user_id) && after?(reply, participation.last_read_at) &&
      (!participation.muted || mentioned?(reply, user_id))
  end

  # A webhook's message is nobody's own (UnreadTracker)
  def own?(message, user_id)
    !message.app_message? && message.user_id == user_id
  end

  def after?(message, read_at)
    read_at.nil? || message.created_at > read_at
  end

  def mentioned?(message, user_id)
    mentions.include?([ message.id, user_id ])
  end

  def mentions
    @mentions ||= Mention.where(message_id: @messages.map(&:id)).pluck(:message_id, :user_id).to_set
  end

  def replies
    @replies ||= @messages.select(&:thread_root_id)
  end

  def participations
    @participations ||= ThreadParticipation.where(root_message_id: replies.map(&:thread_root_id).uniq)
      .index_by { |participation| [ participation.root_message_id, participation.user_id ] }
  end
end
