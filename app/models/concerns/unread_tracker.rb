module UnreadTracker
  extend ActiveSupport::Concern

  included do
    after_create_commit :increment_channel_unread_counts, if: -> { thread_root_id.nil? }
    after_create_commit :increment_thread_unread_counts, if: -> { thread_root_id.present? }
  end

  private

  def increment_channel_unread_counts
    # Increment unread count for all channel memberships except the sender
    ChannelMembership.where(channel: channel)
                     .where.not(user: user)
                     .update_all("unread_count = unread_count + 1")
  end

  def increment_thread_unread_counts
    # Increment unread count for thread participants except the sender
    ThreadParticipation.where(root_message: thread_root)
                       .where.not(user: user)
                       .update_all("unread_count = unread_count + 1")
  end
end
