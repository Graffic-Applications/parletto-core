require "test_helper"

class OrganizationInvitationMailerTest < ActionMailer::TestCase
  include Rails.application.routes.url_helpers

  def setup
    @created_objects = []
    @user = create_user("test1-organization-invitation-mailer@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    @invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "invited@example.com"
    )
    @created_objects << @invitation
  end

  test "should send invitation email" do
    email = OrganizationInvitationMailer.invitation_email(@invitation)

    assert_emails 1 do
      email.deliver_now
    end

    assert_equal [ "invited@example.com" ], email.to
    assert_equal "You're invited to join #{@organization.name} on Parletto", email.subject
  end

  test "links an existing account to the invitation page" do
    existing_user = User.create!(
      name: "Existing User",
      email: "invited@example.com",
      password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42"
    )
    @created_objects << existing_user

    email = OrganizationInvitationMailer.invitation_email(@invitation)
    email.deliver_now

    # Check both HTML and text parts
    html_body = email.html_part ? email.html_part.body.to_s : ""
    text_body = email.text_part ? email.text_part.body.to_s : ""
    combined_body = html_body + text_body

    assert_includes combined_body, invitation_url(@invitation.token)
    assert_not_includes combined_body, login_url
  end

  test "links a new invitee to the invitation page too" do
    email = OrganizationInvitationMailer.invitation_email(@invitation)
    email.deliver_now

    # Check both HTML and text parts
    html_body = email.html_part ? email.html_part.body.to_s : ""
    text_body = email.text_part ? email.text_part.body.to_s : ""
    combined_body = html_body + text_body

    # The page offers sign-up with the token (PARLETTO_SIGNUP=invite_only)
    assert_includes combined_body, invitation_url(@invitation.token)
  end

  test "says when the invitation expires, with the time zone" do
    @invitation.update!(expires_at: Time.utc(2026, 11, 26, 21, 6))
    email = Time.use_zone("America/Chicago") { OrganizationInvitationMailer.invitation_email(@invitation).deliver_now }

    [ email.html_part, email.text_part ].each do |part|
      assert_includes part.body.to_s, "This invitation will expire on November 26, 2026 at 3:06 PM CST."
      assert_includes part.body.to_s, "access to its channels"
    end
  end

  test "should include organization name in subject" do
    email = OrganizationInvitationMailer.invitation_email(@invitation)

    assert_includes email.subject, @organization.name
  end
end
