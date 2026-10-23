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

    # Send updated unread counts after marking as read
    send_updated_unread_counts
  end

  private

  def send_initial_unread_counts
    unread_counts = current_user.unread_counts_for_channels
    organization_counts = current_user.unread_counts_for_organizations

    transmit({
      type: "unread_counts",
      counts: unread_counts,
      organization_counts: organization_counts
    })
  end

  def send_updated_unread_counts
    unread_counts = current_user.unread_counts_for_channels
    organization_counts = current_user.unread_counts_for_organizations

    transmit({
      type: "unread_counts",
      counts: unread_counts,
      organization_counts: organization_counts
    })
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
