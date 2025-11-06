class NotificationBroadcaster::ActionCableAdapter
  # Delivers a notification using Action Cable's NotificationsChannel
  # @param user [User] The user to send the notification to
  # @param payload [Hash] The notification payload
  def deliver(user:, payload:)
    NotificationsChannel.broadcast_to(user, payload)
  end
end
