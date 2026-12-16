require "application_system_test_case"

# The welcome DM from Parletto (PCORE-645): whoever creates an organization
# finds it in the sidebar, reads it with no composer under it, and its
# "Invite your team" link opens the Members page to invite people.
class WelcomeMessagesTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("welcome-dm-owner@example.com", "Wren Owner")
  end

  test "a new organization's creator reads Parletto's welcome DM and its invite link opens the Members page" do
    log_in_as(@user)

    visit onboarding_organizations_create_path
    fill_in "Organization Name", with: "Wren Works"
    click_button "Create Organization"

    assert_current_path %r{\A/organizations/\d+}
    organization = Organization.find_by!(name: "Wren Works")
    dm = organization.channels.direct_messages.sole

    # Under Direct messages in the sidebar, and once its unread count is in,
    # on the home page too
    find("a[href='#{organization_organization_channel_path(organization, dm)}']", text: "Parletto", match: :first).click
    assert_current_path organization_organization_channel_path(organization, dm)
    assert_text "Welcome to Wren Works!"
    assert_text "Press Ctrl+K"
    assert_text "Parletto sends tips here. It can't read replies."
    assert_no_selector "trix-editor"

    click_link "Invite your team"
    assert_current_path organization_organization_settings_members_path(organization)
    assert_button "Send Invitation"
  end
end
