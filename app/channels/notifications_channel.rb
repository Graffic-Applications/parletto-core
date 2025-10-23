class NotificationsChannel < ApplicationCable::Channel
  def subscribed
    # Subscribe to user-specific notification stream
    Rails.logger.info "User #{current_user.id} subscribed to notifications channel"
    stream_for current_user
  end

  def unsubscribed
    Rails.logger.info "User #{current_user.id} unsubscribed from notifications channel"
  end

  def mark_as_read(data)
    # Handle mark-as-read events from the client
    room_id = data["room_id"]
    Rails.logger.info "User #{current_user.id} marked room #{room_id} as read"

    # Here we could update a last_read_at timestamp in the database
    # For now, we'll just acknowledge the event
    # TODO: Implement persistent unread tracking with ChatRoomUser model
  end

  private

  def render_notification(notification_type, data)
    case notification_type
    when "new_message"
      {
        type: "new_message",
        room_id: data[:room_id],
        room_name: data[:room_name],
        message_preview: data[:message_preview],
        sender_name: data[:sender_name],
        timestamp: data[:timestamp]
      }
    when "new_room"
      {
        type: "new_room",
        room_id: data[:room_id],
        room_name: data[:room_name],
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
