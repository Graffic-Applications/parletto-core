class NotificationsChannel < ApplicationCable::Channel
  def subscribed
    # Subscribe to user-specific notification stream
    Rails.logger.debug { "User #{current_user.id} subscribed to notifications channel" }
    stream_for current_user

    # Send initial unread counts to the client
    send_initial_unread_counts
  end

  def unsubscribed
    Rails.logger.debug { "User #{current_user.id} unsubscribed from notifications channel" }
  end

  def mark_as_read(data)
    # Only marks channels the user already belongs to. Never creates a
    # membership here: that would let any client join private channels, DMs
    # or other organizations' channels. Joining goes through the join endpoint.
    membership = current_user.channel_memberships.find_by(channel_id: data["channel_id"])
    return unless membership

    membership.mark_as_read!

    # To every tab and device of the user, as the other reads do: sent only
    # to this one, the phone kept the badge of a channel read on the desktop,
    # and its Unreads page came up empty under it (PCORE-605)
    NotificationBroadcaster.deliver(user: current_user, payload: current_user.unread_counts_payload)
    # Its notifications close there too, however the channel was opened
    NotificationDismissal.channel_read(current_user, membership.channel)
  end

  private

  def send_initial_unread_counts
    transmit(current_user.unread_counts_payload)
  end

  def render_notification(notification_type, data)
    case notification_type
    when "new_message"
      {
        type: "new_message",
        channel_id: data[:channel_id],
        channel_name: data[:channel_name],
        message_preview: data[:message_preview],
        sender_name: data[:sender_name],
        timestamp: data[:timestamp]
      }
    when "new_channel"
      {
        type: "new_channel",
        channel_id: data[:channel_id],
        channel_name: data[:channel_name],
        created_at: data[:created_at]
      }
    when "unread_counts"
      {
        type: "unread_counts",
        counts: data[:counts]
      }
    end
  end
end
