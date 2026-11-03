require "application_system_test_case"

# PCORE-264: an owner invites Gail as a guest to #client-project from
# Settings → Members. Once she joins, she sees only that channel: not General
# and not #internal-roadmap.
class GuestInvitationsSystemTest < ApplicationSystemTestCase
  setup do
    @owner = User.create!(name: "Invite Owner", email: "ginv-sys-owner@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization = Organization.create!(name: "Acme Guest Invites")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "owner")
    @general = @organization.channels.find_by(name: "General") || @organization.channels.create!(name: "General")
    @owner.ensure_membership_in(@general)
    @client = @organization.channels.create!(name: "client-project", created_by: @owner)
    @internal = @organization.channels.create!(name: "internal-roadmap", created_by: @owner)
    [ @client, @internal ].each { |channel| @owner.ensure_membership_in(channel) }
  end

  def channel_link(channel)
    "nav a[href='#{organization_organization_channel_path(@organization, channel)}']"
  end

  test "an owner invites a guest to a chosen channel and the guest sees only that channel" do
    log_in_as(@owner)
    visit organization_organization_settings_members_path(@organization)
    fill_in "Email Address", with: "ginv-sys-gail@example.com"
    choose "Guest"
    assert_text "A guest joins only the channels you choose"

    click_button "Send Invitation"
    assert_text "Choose at least one channel for a guest"
    assert_nil OrganizationInvitation.find_by(email: "ginv-sys-gail@example.com")

    check "client-project"
    click_button "Send Invitation"
    assert_text "Joins #client-project"
    within(:xpath, "//h4[normalize-space()='ginv-sys-gail@example.com']/..") { assert_selector "[data-testid='guest-badge']" }
    # The form is back to a member invitation
    assert_checked_field "Member"
    assert_no_field "client-project"

    invitation = OrganizationInvitation.find_by!(email: "ginv-sys-gail@example.com")
    assert_equal "guest", invitation.role
    assert_equal [ @client.id ], invitation.channel_ids

    gail = User.create!(name: "Gail Guest", email: "ginv-sys-gail@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    assert invitation.accept!(gail)

    Capybara.reset_session!
    log_in_as(gail)
    visit organization_organization_root_path(@organization)
    assert_selector channel_link(@client)
    assert_no_selector channel_link(@general)
    assert_no_selector channel_link(@internal)
  end
end
