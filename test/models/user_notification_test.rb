require "test_helper"

# The notification inbox: an invitation for someone who already has an
# account reaches them as a UserNotification, listed while it can still be
# accepted, with a live update to their tabs and a push.
class UserNotificationTest < ActiveSupport::TestCase
  include ActiveJob::TestHelper
  include ActionCable::TestHelper

  setup do
    @created_objects = []
    @user = create_user("inbox-owner@example.com", "Olive Owner")
    @organization = create_organization("Inbox Org")
    @invitee = create_user("inbox-invitee@example.com", "Ivy Invitee")
  end

  test "an invitation for an existing account puts it in their inbox, unread, tells their tabs and enqueues a push" do
    invitation = invite(@invitee.email)

    notification = nil
    assert_broadcasts(NotificationsChannel.broadcasting_for(@invitee), 1) do
      assert_enqueued_with(job: OrganizationInvitationPushJob) do
        notification = UserNotification.notify_invitation(invitation)
      end
    end

    assert_equal [ @invitee, invitation, "organization_invitation", false ],
      [ notification.user, notification.organization_invitation, notification.kind, notification.read? ]
    assert_equal [ notification ], UserNotification.listed(@invitee).to_a
    assert_equal 1, UserNotification.unread_count(@invitee)
    message = broadcasts(NotificationsChannel.broadcasting_for(@invitee)).last
    payload = JSON.parse(message)
    assert_equal "notifications_changed", payload["type"]
    assert_equal "Inbox Org", payload.dig("notification", "invitation", "organization", "name")
    assert_equal "Olive Owner", payload.dig("notification", "invitation", "invited_by_name")
  end

  test "the invited email matches whatever its case and spaces" do
    invitation = invite("  Inbox-Invitee@Example.COM ")

    assert_equal "inbox-invitee@example.com", invitation.email
    assert UserNotification.notify_invitation(invitation)
  end

  test "nothing for an email without an account, a deleted account, or someone already in the organization" do
    assert_no_enqueued_jobs(only: OrganizationInvitationPushJob) do
      assert_nil UserNotification.notify_invitation(invite("nobody-yet@example.com"))

      deleted = create_user("inbox-deleted@example.com", "Gone")
      invitation = invite(deleted.email)
      deleted.update_column(:deleted_at, Time.current)
      assert_nil UserNotification.notify_invitation(invitation)

      member = create_user("inbox-member@example.com", "Already In")
      OrganizationMembership.create!(user: member, organization: @organization, role: "member")
      assert_nil UserNotification.notify_invitation(invite(member.email))
    end
    assert_equal 0, UserNotification.count
  end

  test "a resend makes a read notification unread again and pushes again" do
    invitation = invite(@invitee.email)
    notification = UserNotification.notify_invitation(invitation)
    notification.update!(read_at: Time.current)
    assert_equal 0, UserNotification.unread_count(@invitee)

    assert_enqueued_with(job: OrganizationInvitationPushJob) do
      assert_no_difference "UserNotification.count" do
        UserNotification.notify_invitation(invitation)
      end
    end
    assert_equal 1, UserNotification.unread_count(@invitee)
  end

  test "listed is newest first, and a resend moves an invitation back to the top" do
    first = UserNotification.notify_invitation(invite(@invitee.email))
    second = UserNotification.notify_invitation(invite(@invitee.email, organization: other_organization("Second Org")))
    assert_equal [ second, first ], UserNotification.listed(@invitee).to_a

    travel 1.minute do
      UserNotification.notify_invitation(first.organization_invitation)
    end
    assert_equal [ first, second ], UserNotification.listed(@invitee).to_a
  end

  test "listed leaves out answered, expired, rescinded and other people's invitations, and organizations already joined" do
    accepted = UserNotification.notify_invitation(invite(@invitee.email, organization: other_organization("Accepted Org")))
    expired = UserNotification.notify_invitation(invite(@invitee.email, organization: other_organization("Expired Org")))
    rescinded = UserNotification.notify_invitation(invite(@invitee.email, organization: other_organization("Rescinded Org")))
    joined_org = other_organization("Joined Org")
    UserNotification.notify_invitation(invite(@invitee.email, organization: joined_org))
    pending = UserNotification.notify_invitation(invite(@invitee.email))
    assert_equal 5, UserNotification.listed(@invitee).count

    accepted.organization_invitation.update!(accepted_at: Time.current)
    expired.organization_invitation.update!(expires_at: 1.minute.ago)
    rescinded.organization_invitation.destroy!
    OrganizationMembership.create!(user: @invitee, organization: joined_org, role: "member") # with a join link
    # The invitee's address changed: the invitation was for the old one
    other = create_user("inbox-other@example.com", "Otto Other")
    assert_empty UserNotification.listed(other)

    assert_equal [ pending ], UserNotification.listed(@invitee).to_a
    assert_not UserNotification.exists?(rescinded.id), "deleted with its invitation"
  end

  test "deleting the account deletes its notifications" do
    UserNotification.notify_invitation(invite(@invitee.email))

    assert_difference "UserNotification.count", -1 do
      @invitee.anonymize!
    end
  end

  private

  def invite(email, organization: @organization)
    OrganizationInvitation.create!(organization: organization, invited_by: @user, email: email)
  end

  # create_organization makes @user its owner
  def other_organization(name)
    create_organization(name)
  end
end
