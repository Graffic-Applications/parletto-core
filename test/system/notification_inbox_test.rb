require "application_system_test_case"

# PCORE-597: someone with an account is invited to another organization
# while they are in their own. The bell in the org rail gets a badge and a
# toast says who invited them, live; the inbox lists the invitation with
# Accept and Decline.
class NotificationInboxTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("inbox-sys-owner@example.com", "Olive Owner")
    @organization = create_organization("Acme")
    @user = create_user("inbox-sys-invitee@example.com", "Ivy Invitee")
    @invitee = @user
    @home = create_organization("Home Org")
    @owner = User.find_by!(email: "inbox-sys-owner@example.com")
  end

  test "a new invitation shows live on the bell, and Accept opens the organization" do
    log_in_as(@invitee)
    await_cable_subscription { visit organization_organization_root_path(@home) }
    assert_no_selector "[data-inbox-unread-count]"

    UserNotification.notify_invitation(invite)

    assert_text "Olive Owner invited you to join Acme"
    # The rail's bell; the phone's top bar is hidden at this width
    assert_selector "a[data-inbox-bell] [data-inbox-unread-count]", text: "1"
    find("a[data-inbox-bell]").click

    assert_current_path "/notifications"
    assert_text "Olive Owner invited you to join Acme"
    assert_no_selector "[data-sonner-toast]" # the inbox answers the toast
    assert_selector "[data-inbox-new]" # unread when the inbox opened
    click_button "Accept"

    assert_current_path organization_organization_root_path(@organization)
    assert @invitee.member_of?(@organization)
  end

  test "Decline from the inbox, opened with no notification pushed yet in this tab" do
    UserNotification.notify_invitation(invite)
    log_in_as(@invitee)
    visit "/notifications"

    assert_text "Olive Owner invited you to join Acme"
    click_button "Decline"

    assert_text "You're all caught up"
    assert_not @invitee.member_of?(@organization)
    assert_not OrganizationInvitation.exists?(organization: @organization, email: @invitee.email)
  end

  private

  def invite
    OrganizationInvitation.create!(organization: @organization, invited_by: @owner, email: @invitee.email)
  end
end
