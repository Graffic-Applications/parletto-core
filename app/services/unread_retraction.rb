# Deleting messages (PCORE-352) takes them off the badges that counted them.
# Counts are plain numbers, so who had a message counted is worked out again
# from the rules that bumped them:
#
# - ChannelMembership#unread_count, for a message in the channel's timeline
#   (UnreadTracker): everyone but its author whose read point is before it,
#   unless they muted the channel and aren't mentioned. For a reply only in
#   its thread (ThreadReplyService): those with an unmuted participation not
#   read since, who wrote in the thread before it or are mentioned.
# - ThreadParticipation#unread_count, for any reply (UnreadTracker and
#   ThreadReplyService): everyone but its author with a participation not
#   read since, unless they muted it and aren't mentioned. Opening the thread
#   takes that count off the channel's too, so it goes down with it.
#
# Counts never go below 0. Run apply! before the messages are marked deleted
# (who wrote earlier in a thread leaves deleted replies out), then broadcast
# once that is committed.
class UnreadRetraction
  def initialize(messages)
    @messages = messages.to_a
    @channel_user_ids = Set.new
    @threads = Set.new
  end

  def apply!
    return self if @messages.empty?

    channel_decrements.each { |membership, count| decrement(membership, count) }
    @channel_user_ids.merge(channel_decrements.map { |membership, _| membership.user_id })
    thread_decrements.each { |participation, count| decrement(participation, count) }
    @threads.merge(thread_decrements.map { |participation, _| [ participation.user_id, participation.root_message_id ] })
    self
  end

  def broadcast
    User.where(id: @channel_user_ids.to_a).find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "unread_counts",
        counts: user.unread_counts_for_channels,
        organization_counts: user.unread_counts_for_organizations
      })
    end

    @threads.each do |user_id, root_id|
      participation = ThreadParticipation.includes(:user, :root_message).find_by(user_id: user_id, root_message_id: root_id)
      next unless participation

      NotificationBroadcaster.deliver(user: participation.user, payload: {
        type: "thread_unread_counts",
        root_message_id: root_id,
        unread_count: participation.unread_count,
        channel_id: participation.root_message.channel_id
      })
    end
  end

  private

  def decrement(record, count)
    record.class.where(id: record.id)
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
      (thread_author_ids(message).include?(user_id) || mentioned?(message, user_id))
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

  def thread_author_ids(reply)
    (@thread_author_ids ||= {})[reply.id] ||= ThreadParticipants.author_ids(reply)
  end
end
