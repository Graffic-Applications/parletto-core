module UnreadTracker
  extend ActiveSupport::Concern

  included do
    # A reply also sent to the channel counts there once, here
    # A system line ("Bo joined #General") counts for nobody
    after_create_commit :increment_channel_unread_counts, if: :in_channel_timeline?, unless: -> { imported || system? }
    after_create_commit :increment_thread_unread_counts, if: -> { thread_root_id.present? }, unless: :imported
  end

  # Mentions bypass mute, but MessageCreationService and ThreadReplyService
  # parse them after the save, so the callbacks above find none.
  # Run once mentions are parsed: a member who muted the channel, or the
  # thread for a reply, and is mentioned is counted here. Nobody is counted
  # twice, whichever runs first.
  def count_mentions_past_mute!
    mentioned_user_ids = mentions.pluck(:user_id) - blocked_recipient_ids.to_a
    return if mentioned_user_ids.empty?

    if in_channel_timeline?
      ChannelMembership.where(channel: channel, user_id: mentioned_user_ids, notification_level: "muted")
                       .where.not(user: author)
                       .find_each { |membership| count_unread(membership, unread_counted_membership_ids) }
    end
    if thread_root_id.present?
      ThreadParticipation.where(root_message_id: thread_root_id, user_id: mentioned_user_ids, muted: true)
                         .where.not(user: author)
                         .find_each { |participation| count_unread(participation, unread_counted_participation_ids) }
    end
  end

  private

  def increment_channel_unread_counts
    # Increment unread count for channel memberships except the sender
    # Skip muted memberships unless the user is mentioned (mentions bypass mute)
    # Increment if not muted, or if muted but mentioned, in one UPDATE
    # A DM from someone they blocked counts for nobody who did
    others = ChannelMembership.where(channel: channel).where.not(user: author)
      .where.not(user_id: blocked_recipient_ids.to_a)
    count_unread_all(others.unmuted.or(others.where(user_id: mentions.select(:user_id))), unread_counted_membership_ids)
  end

  def increment_thread_unread_counts
    # Increment unread count for thread participants except the sender
    # Skip muted participations unless the user is mentioned (mentions bypass mute)
    others = ThreadParticipation.where(root_message: thread_root).where.not(user: author)
      .where.not(user_id: blocked_recipient_ids.to_a)
    count_unread_all(others.where(muted: false).or(others.where(user_id: mentions.select(:user_id))), unread_counted_participation_ids)
  end

  def count_unread(record, counted_ids)
    record.increment!(:unread_count) if counted_ids.add?(record.id)
  end

  # count_unread for every row of +scope+ at once
  def count_unread_all(scope, counted_ids)
    ids = scope.pluck(:id).reject { |id| counted_ids.include?(id) }
    return if ids.empty?

    counted_ids.merge(ids)
    scope.klass.where(id: ids).update_all("unread_count = unread_count + 1")
  end

  def unread_counted_membership_ids
    @unread_counted_membership_ids ||= Set.new
  end

  def unread_counted_participation_ids
    @unread_counted_participation_ids ||= Set.new
  end
end
