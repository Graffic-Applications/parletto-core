# Asks GitHub for the latest Parletto release, at most once a day, for the
# server admins' update notice. Enqueued by UpdateNotice when its cached
# answer has expired; see there.
class UpdateCheckJob < ApplicationJob
  queue_as :default

  def perform
    return unless UpdateNotice.enabled?

    UpdateNotice.check
  end
end
