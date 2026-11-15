class Session < ApplicationRecord
  belongs_to :user
  # Signing out a session also unsubscribes the browser it was in from Web
  # Push, and the app it was in from native push, and so does its expiry:
  # cleanup_expired deletes them itself, since it skips callbacks.
  has_many :push_subscriptions, dependent: :delete_all
  has_many :native_push_devices, dependent: :delete_all

  # Session expires after 30 days of inactivity
  SESSION_EXPIRY_DURATION = 30.days

  # Scopes for session management
  scope :expired, -> { where("last_seen_at < ?", SESSION_EXPIRY_DURATION.ago) }
  scope :active, -> { where("last_seen_at >= ?", SESSION_EXPIRY_DURATION.ago) }

  # Every sign-out (Logout, "Sign out" and "Sign out all other sessions",
  # a password change or reset, deleting the account) destroys the row, so a
  # websocket still open from that browser stops getting broadcasts at once.
  # It is told not to reconnect (it would be rejected without a session row),
  # so the web app checks at once and goes to the sign-in page.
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
  #
  # Their push subscriptions and native push devices go first, so a device that can no longer sign
  # in stops getting message previews; the foreign key would
  # otherwise keep them with no session. An expired session never becomes
  # active again (find_session_by_cookie destroys it), so the ids can't go
  # stale in between. Subscriptions already left without a session (by
  # older cleanups) are deleted too: every subscription is made
  # with the session it was made in.
  def self.cleanup_expired(batch_size: 1000)
    deleted_count = 0
    PushSubscription.where(session_id: nil).delete_all
    NativePushDevice.where(session_id: nil).delete_all

    loop do
      # Delete in batches to avoid long-running transactions
      ids = expired.limit(batch_size).pluck(:id)
      PushSubscription.where(session_id: ids).delete_all
      NativePushDevice.where(session_id: ids).delete_all
      count = where(id: ids).delete_all
      deleted_count += count

      break if ids.size < batch_size
    end

    deleted_count
  end
end
