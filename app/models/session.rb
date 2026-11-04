class Session < ApplicationRecord
  belongs_to :user
  # Signing out a session also unsubscribes the browser it was in from Web
  # Push (PCORE-285). cleanup_expired deletes without callbacks, so those
  # subscriptions stay, with no session, until a push to them fails.
  has_many :push_subscriptions, dependent: :delete_all

  # Session expires after 30 days of inactivity
  SESSION_EXPIRY_DURATION = 30.days

  # Scopes for session management
  scope :expired, -> { where("last_seen_at < ?", SESSION_EXPIRY_DURATION.ago) }
  scope :active, -> { where("last_seen_at >= ?", SESSION_EXPIRY_DURATION.ago) }

  # Every sign-out (Logout, "Sign out" and "Sign out all other sessions",
  # a password change or reset, deleting the account) destroys the row, so a
  # websocket still open from that browser stops getting broadcasts at once.
  # It is told not to reconnect (it would be rejected without a session row,
  # PCORE-277), so the web app checks at once and goes to the sign-in page
  # (PCORE-279).
  after_destroy_commit :disconnect_cable

  def disconnect_cable
    ActionCable.server.remote_connections.where(current_user: user, current_session: self).disconnect(reconnect: false)
  end

  # Check if session is expired
  def expired?
    last_seen_at.nil? || last_seen_at < SESSION_EXPIRY_DURATION.ago
  end

  # Update last seen timestamp (throttled to avoid excessive DB writes)
  # Only updates if last_seen_at is older than 1 hour
  def touch_last_seen!
    return if last_seen_at && last_seen_at > 1.hour.ago

    update_column(:last_seen_at, Time.current)
  end

  # Class method to clean up expired sessions
  # Returns the number of sessions deleted
  def self.cleanup_expired(batch_size: 1000)
    deleted_count = 0

    loop do
      # Delete in batches to avoid long-running transactions
      batch = expired.limit(batch_size)
      count = batch.delete_all
      deleted_count += count

      break if count < batch_size
    end

    deleted_count
  end
end
