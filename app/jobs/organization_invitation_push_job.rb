# "You were invited to join <Org>": a Web Push and a native push (APNs, FCM)
# to the invitee's devices when an invitation reaches their inbox
# (UserNotification.notify_invitation), on creation or resend. Tapping it
# opens the inbox, /notifications, with Accept and Decline.
#
# Unlike a message, it goes out with Parletto open too: the invitation is
# for an organization other than the ones whose pages are open. Not while
# the invitee paused notifications, and not once the invitation was
# answered, rescinded or expired, or the notification was read, by the time
# the job runs. Devices are handled as in WebPushJob (PushDelivery). Not
# retried, since a retry would notify again the devices that already got it.
class OrganizationInvitationPushJob < ApplicationJob
  include PushDelivery

  queue_as :default

  discard_on ActiveJob::DeserializationError

  URL = "/notifications".freeze

  # Never raises into creating the invitation
  def self.enqueue_for(notification)
    perform_later(notification)
  rescue StandardError => e
    Rails.logger.error("OrganizationInvitationPushJob: not enqueued for notification #{notification.id}: #{e.class}: #{e.message}")
  end

  def perform(notification)
    user = notification.user
    return if notification.read? || user.deleted_at || user.notifications_paused_until_active
    return unless UserNotification.listed(user).exists?(notification.id)

    platforms = NativePush.platforms
    NativePush.session do |native|
      deliver_to_user(native, user, platforms, payload_for(notification.organization_invitation))
    end
  end

  private

  # { title, body, tag, url }. The tag is the invitation's, so a resend
  # replaces the earlier notification on the device.
  def payload_for(invitation)
    organization = invitation.organization
    inviter = invitation.invited_by&.name
    {
      title: "You were invited to join #{organization.name}",
      body: inviter ? "#{inviter} invited you to #{organization.name}. Tap to accept or decline." : "Tap to accept or decline.",
      tag: "invitation-#{invitation.id}",
      url: URL
    }
  end
end
