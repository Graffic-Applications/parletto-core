module UnreadTracker
  extend ActiveSupport::Concern

  included do
    # A reply also sent to the channel (PCORE-230) counts there once, here
    after_create_commit :increment_channel_unread_counts, if: :in_channel_timeline?
    after_create_commit :increment_thread_unread_counts, if: -> { thread_root_id.present? }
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
        membership.increment!(:unread_count)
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
        participation.increment!(:unread_count)
      end
    end
  end
end
