# Scheduled job to clean up expired sessions from the database.
# This runs periodically to remove sessions that haven't been used
# within the SESSION_EXPIRY_DURATION (default: 30 days).
#
# Configure in config/recurring.yml to run daily.
class CleanupExpiredSessionsJob < ApplicationJob
  queue_as :default

  def perform
    deleted_count = Session.cleanup_expired

    if deleted_count > 0
      Rails.logger.info "[CleanupExpiredSessionsJob] Deleted #{deleted_count} expired sessions"
    end
  end
end
