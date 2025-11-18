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

  def teardown
    # Clean up in reverse order of dependencies
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
  end

  test "should send invitation email" do
    email = OrganizationInvitationMailer.invitation_email(@invitation)

    assert_emails 1 do
      email.deliver_now
    end

    assert_equal [ "invited@example.com" ], email.to
    assert_equal "You're invited to join #{@organization.name} on Parletto", email.subject
  end

  test "should include login URL if user exists" do
    existing_user = User.create!(
      name: "Existing User",
      email: "invited@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    @created_objects << existing_user

    email = OrganizationInvitationMailer.invitation_email(@invitation)
    email.deliver_now

    # Check both HTML and text parts
    html_body = email.html_part ? email.html_part.body.to_s : ""
    text_body = email.text_part ? email.text_part.body.to_s : ""
    combined_body = html_body + text_body

    assert_includes combined_body, login_url
  end

  test "should include signup URL if user does not exist" do
    email = OrganizationInvitationMailer.invitation_email(@invitation)
    email.deliver_now

    # Check both HTML and text parts
    html_body = email.html_part ? email.html_part.body.to_s : ""
    text_body = email.text_part ? email.text_part.body.to_s : ""
    combined_body = html_body + text_body

    assert_includes combined_body, new_user_url
  end

  test "should include organization name in subject" do
    email = OrganizationInvitationMailer.invitation_email(@invitation)

    assert_includes email.subject, @organization.name
  end
end
