class NotificationsChannel < ApplicationCable::Channel
  def subscribed
    # Subscribe to user-specific notification stream
    Rails.logger.info "User #{current_user.id} subscribed to notifications channel"
    stream_for current_user

    # Send initial unread counts to the client
    send_initial_unread_counts
  end

  def unsubscribed
    Rails.logger.info "User #{current_user.id} unsubscribed from notifications channel"
  end

  def mark_as_read(data)
    # Handle mark-as-read events from the client
    channel_id = data["channel_id"]
    Rails.logger.info "=== SERVER: MARK AS READ REQUEST ==="
    Rails.logger.info "User #{current_user.id} marked channel #{channel_id} as read"
    Rails.logger.info "Data received: #{data.inspect}"

    # Find or create membership and update last_read_at
    channel = Channel.find(channel_id)
    Rails.logger.info "Found channel: #{channel.name} (ID: #{channel.id})"

    membership = current_user.channel_memberships.find_or_create_by(channel: channel)
    Rails.logger.info "Found/created membership: #{membership.inspect}"
    Rails.logger.info "Previous last_read_at: #{membership.last_read_at}"

    membership.mark_as_read!
    Rails.logger.info "Updated last_read_at to: #{membership.last_read_at}"

    # Send updated unread counts after marking as read
    send_updated_unread_counts

    Rails.logger.info "=== SERVER: MARK AS READ COMPLETED ==="
    Rails.logger.info "Updated last_read_at for user #{current_user.id} in channel #{channel_id}"
  end

  private

  def send_initial_unread_counts
    unread_counts = current_user.unread_counts_for_channels
    Rails.logger.info "=== SENDING INITIAL UNREAD COUNTS ==="
    Rails.logger.info "Sending initial unread counts to user #{current_user.id}: #{unread_counts}"

    transmit({
      type: "unread_counts",
      counts: unread_counts
    })
  end

  def send_updated_unread_counts
    unread_counts = current_user.unread_counts_for_channels
    Rails.logger.info "=== SENDING UPDATED UNREAD COUNTS ==="
    Rails.logger.info "Sending updated unread counts to user #{current_user.id}: #{unread_counts}"

    transmit({
      type: "unread_counts",
      counts: unread_counts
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
