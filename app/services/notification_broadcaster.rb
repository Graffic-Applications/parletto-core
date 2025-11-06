class NotificationBroadcaster
  # Main entry point for broadcasting notifications
  # @param user [User] The user to send the notification to
  # @param payload [Hash] The notification payload (must include :type)
  def self.deliver(user:, payload:)
    new.deliver(user: user, payload: payload)
  end

  # Batch delivery for multiple users with the same payload
  # @param users [Enumerable<User>] The users to send notifications to
  # @param payload [Hash] The notification payload (must include :type)
  def self.deliver_to_users(users:, payload:)
    new.deliver_to_users(users: users, payload: payload)
  end

  def initialize(adapter: nil)
    @adapter = adapter || default_adapter
  end

  def deliver(user:, payload:)
    validate_payload!(payload)
    @adapter.deliver(user: user, payload: payload)
  end

  def deliver_to_users(users:, payload:)
    validate_payload!(payload)
    users.each { |user| @adapter.deliver(user: user, payload: payload) }
  end

  private

  def default_adapter
    NotificationBroadcaster::ActionCableAdapter.new
  end

  def validate_payload!(payload)
    raise ArgumentError, "Payload must include :type" unless payload[:type] || payload["type"]
  end
end
