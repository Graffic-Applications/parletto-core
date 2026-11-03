require "application_system_test_case"

# PCORE-252: an owner makes Mia a guest in Settings → Members and adds her to
# #client-project. Mia then sees only that channel: not General, not
# #internal-roadmap, in the sidebar or the channel browser, which offers her
# no "Create Channel".
class GuestMembersSystemTest < ApplicationSystemTestCase
  setup do
    @owner = User.create!(name: "Guest Owner", email: "guest-sys-owner@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization = Organization.create!(name: "Acme Guests")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "owner")
    @general = @organization.channels.find_by(name: "General") || @organization.channels.create!(name: "General")
    @owner.ensure_membership_in(@general)
    @mia = User.create!(name: "Mia Contractor", email: "guest-sys-mia@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    OrganizationMembership.create!(user: @mia, organization: @organization, role: "member")
    @client = @organization.channels.create!(name: "client-project", created_by: @owner)
    @internal = @organization.channels.create!(name: "internal-roadmap", created_by: @owner)
    [ @client, @internal ].each { |channel| @owner.ensure_membership_in(channel) }
  end

  def channel_link(channel)
    "nav a[href='#{organization_organization_channel_path(@organization, channel)}']"
  end

  test "an owner makes a member a guest and the guest sees only the channel they were added to" do
    log_in_as(@owner)
    visit organization_organization_settings_members_path(@organization)
    assert_text "Guests see only the channels they're added to"
    find("button[aria-label='Actions for Mia Contractor']").click
    click_button "Make Guest"
    assert_text "Mia Contractor is now a guest."
    assert_selector "[data-testid='member-role']", text: "Guest"
    assert_equal "guest", @mia.organization_membership_for(@organization).reload.role
    assert_not @mia.channel_memberships.exists?(channel: @general)

    @mia.ensure_membership_in(@client)

    Capybara.reset_session!
    log_in_as(@mia)
    assert_selector channel_link(@client)
    assert_no_selector channel_link(@general)
    assert_no_selector channel_link(@internal)

    visit organization_organization_new_channel_path(@organization)
    within("#quick-switcher-results") { assert_text "client-project" }
    assert_selector "#quick-switcher-input[placeholder='Search your channels and direct messages…']"
    assert_no_text "internal-roadmap"
    find("#quick-switcher-input").fill_in(with: "guest-room")
    within("#quick-switcher-results") { assert_no_text "client-project" }
    assert_no_text "Searching…"
    assert_no_text "Create Channel"
  end
end
