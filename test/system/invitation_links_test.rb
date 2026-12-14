require "application_system_test_case"

# The invitation email's link, /invitations/:token: a browser that is already
# signed in goes straight to accepting; a signed-out one logs in and comes
# back to the same page; another account is told whose invitation it is
# (PCORE-596).
class InvitationLinksSystemTest < ApplicationSystemTestCase
  setup do
    @owner = User.create!(name: "Owner", email: "owner-invitation-links@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization = Organization.create!(name: "Acme Invites")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "owner")
    @invitee = User.create!(name: "Dana", email: "dana-invitation-links@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @owner, email: @invitee.email)
  end

  test "signed in: the link opens the accept page and joining lands in the organization" do
    log_in_as @invitee

    visit invitation_path(@invitation.token)

    assert_text "Join Acme Invites to see its channels"
    assert_no_current_path login_path
    click_button "Join Acme Invites"

    assert_current_path %r{\A/organizations/#{@organization.id}}
    assert @invitee.member_of?(@organization)
  end

  test "signed out: logging in comes back to the accept page" do
    visit invitation_path(@invitation.token)
    assert_text "Log in or sign up as #{@invitee.email} to join Acme Invites."
    click_link "Log in to accept"

    fill_in "email", with: @invitee.email
    fill_in "password", with: "parletto-demo-42"
    assert_field "email", with: @invitee.email
    click_button "Login"

    assert_current_path invitation_path(@invitation.token)
    click_button "Join Acme Invites"

    assert_current_path %r{\A/organizations/#{@organization.id}}
    assert @invitee.member_of?(@organization)
  end

  test "signed in as someone else: says whose invitation it is, and logging out comes back to it" do
    other = User.create!(name: "Other", email: "other-invitation-links@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    log_in_as other

    visit invitation_path(@invitation.token)

    assert_text "This invitation is for #{@invitee.email}, but you're logged in as #{other.email}."
    assert_no_button "Join Acme Invites"
    click_button "Log out"

    assert_link "Log in to accept"
    assert_current_path invitation_path(@invitation.token)
  end
end
