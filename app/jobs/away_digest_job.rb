# Sends the away email (AwayDigest) to everyone due one, organization by
# organization: one email per person and organization. Recurring every 15
# minutes (config/recurring.yml). Does nothing when the server has no SMTP
# (parletto:doctor reports that).
#
# Each membership is claimed before its email goes out, so an overlapping run
# or a failing mail server never sends twice within digest_hours. A failure
# is logged and the next person gets theirs.
class AwayDigestJob < ApplicationJob
  queue_as :default

  def perform
    return unless ApplicationMailer.configured?

    now = Time.current
    Organization.find_each do |organization|
      AwayDigest.candidates(organization, now: now).find_each do |membership|
        # Outside their notification schedule; the email waits for the window
        next if membership.user.notifications_paused_until_active(now)

        digest = AwayDigest.build(membership, now: now)
        next unless digest && AwayDigest.claim(membership, now: now)

        AwayDigestMailer.digest(digest).deliver_now
      rescue StandardError => e
        Rails.logger.error "[AwayDigestJob] Failed for membership #{membership.id}: #{e.class}: #{e.message}"
      end
    end
  end
end
