# The notification inbox, the bell in the org rail: things to tell a user
# about outside any one organization, so they show whichever organization
# is open. For now one kind: an invitation to join another organization,
# with Accept and Decline right in the list (Api::V1::NotificationsController).
#
# An invitation reaches the inbox of the account with its email, if there is
# one, when it is created or resent (UserNotification.notify_invitation). An
# invitation for someone without an account waits for them to sign up, as
# before; sign-up and login take them to the onboarding page that lists it.
#
# A notification is listed only while its invitation can still be
# accepted (UserNotification.listed): not once it is accepted, expired or
# rescinded (deleted with it), and not after the user joined that
# organization some other way, e.g. with a join link. Unread until the
# user opens the inbox.
class UserNotification < ApplicationRecord
  KINDS = %w[organization_invitation].freeze

  belongs_to :user
  belongs_to :organization_invitation, optional: true

  validates :kind, inclusion: { in: KINDS }

  scope :unread, -> { where(read_at: nil) }

  class << self
    # The user's notifications that still need an answer, newest first
    def listed(user)
      user.user_notifications
        .joins(:organization_invitation)
        .merge(OrganizationInvitation.active)
        .where(organization_invitations: { email: user.email })
        .where.not(organization_invitations: { organization_id: user.organization_memberships.select(:organization_id) })
        .order(updated_at: :desc, id: :desc)
    end

    def unread_count(user)
      listed(user).unread.count
    end

    # Puts a new or resent invitation in its invitee's inbox, unread again,
    # tells their open tabs, and pushes "You were invited to join <Org>" to
    # their devices. Nothing when nobody has the invited email yet, or they
    # are already in the organization. Returns the notification or nil.
    def notify_invitation(invitation)
      user = User.active.find_by(email: invitation.email, bot: false)
      return if user.nil? || user.member_of?(invitation.organization)

      notification = find_or_initialize_by(user: user, organization_invitation: invitation)
      notification.kind = "organization_invitation"
      notification.read_at = nil
      notification.updated_at = Time.current # a resend moves it back to the top
      notification.save!

      broadcast_changed(user, invitation: notification)
      OrganizationInvitationPushJob.enqueue_for(notification)
      notification
    end

    # Tells the user's open tabs to refetch the inbox and its badge;
    # +invitation+, a new one, also gets a toast
    def broadcast_changed(user, invitation: nil)
      payload = { type: "notifications_changed" }
      payload[:notification] = invitation.as_inbox_json if invitation
      NotificationsChannel.broadcast_to(user, payload)
    end
  end

  def read?
    read_at.present?
  end

  # { id, kind, read, created_at, invitation: { organization, invited_by, role } }
  def as_inbox_json
    invitation = organization_invitation
    organization = invitation.organization
    {
      id: id,
      kind: kind,
      read: read?,
      created_at: updated_at.iso8601,
      invitation: {
        id: invitation.id,
        role: invitation.role,
        expires_at: invitation.expires_at.iso8601,
        invited_by_name: invitation.invited_by&.name,
        organization: {
          id: organization.id,
          name: organization.name,
          member_count: organization.organization_memberships.size
        }
      }
    }
  end
end
