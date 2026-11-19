module UnreadTracker
  extend ActiveSupport::Concern

  included do
    # A reply also sent to the channel counts there once, here
    after_create_commit :increment_channel_unread_counts, if: :in_channel_timeline?, unless: :imported
    after_create_commit :increment_thread_unread_counts, if: -> { thread_root_id.present? }, unless: :imported
  end

  # Mentions bypass mute, but MessageCreationService and ThreadReplyService
  # parse them after the save, so the callbacks above find none.
  # Run once mentions are parsed: a member who muted the channel, or the
  # thread for a reply, and is mentioned is counted here. Nobody is counted
  # twice, whichever runs first.
  def count_mentions_past_mute!
    mentioned_user_ids = mentions.pluck(:user_id)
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
    mentioned_user_ids = mentions.pluck(:user_id).to_set

    ChannelMembership.where(channel: channel)
                     .where.not(user: author)
                     .find_each do |membership|
      # Increment if not muted, or if muted but mentioned
      unless membership.muted && !mentioned_user_ids.include?(membership.user_id)
        count_unread(membership, unread_counted_membership_ids)
      end
    end
  end

  def increment_thread_unread_counts
    # Increment unread count for thread participants except the sender
    # Skip muted participations unless the user is mentioned (mentions bypass mute)
    mentioned_user_ids = mentions.pluck(:user_id).to_set

    ThreadParticipation.where(root_message: thread_root)
                       .where.not(user: author)
                       .find_each do |participation|
      # Increment if not muted, or if muted but mentioned
      unless participation.muted && !mentioned_user_ids.include?(participation.user_id)
        count_unread(participation, unread_counted_participation_ids)
      end
    end
  end

  def count_unread(record, counted_ids)
    record.increment!(:unread_count) if counted_ids.add?(record.id)
  end

  def unread_counted_membership_ids
    @unread_counted_membership_ids ||= Set.new
  end

  def unread_counted_participation_ids
    @unread_counted_participation_ids ||= Set.new
  end
end
