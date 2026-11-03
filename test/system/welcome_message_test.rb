require "application_system_test_case"

# PCORE-259: an owner writes a welcome message in Organization details; someone
# who joins afterwards sees it once on the dashboard, dismisses it, and it stays
# dismissed after a reload until they reopen it beside the rail gear.
class WelcomeMessageSystemTest < ApplicationSystemTestCase
  setup do
    @created_objects = []
    @user = create_user("welcome-owner@example.com", "Welcome Owner")
    @organization = create_organization("Acme Welcome")
  end

  test "an owner sets it and a new member sees it once" do
    log_in_as(@user)
    visit organization_organization_settings_details_path(@organization)

    assert_text "Shown once to people who join"
    fill_in "welcome-message", with: "Say hi in **#general**"
    within("[data-welcome-message-preview]") { assert_selector "strong", text: "#general" }
    click_button "Save welcome message"
    assert_text "Welcome message saved"
    assert_equal "Say hi in **#general**", @organization.reload.welcome_message

    newcomer = create_user("welcome-newcomer@example.com", "Newcomer")
    OrganizationMembership.create!(user: newcomer, organization: @organization, role: "member")
    Capybara.reset_session!
    log_in_as(newcomer)
    visit organization_organization_root_path(@organization)

    card = find("[data-welcome-message]")
    assert card.has_text?("A note from the Acme Welcome admins")
    assert card.has_selector?("strong", text: "#general")
    find("button[aria-label='Dismiss welcome message']").click
    assert_no_selector "[data-welcome-message]"
    assert newcomer.organization_membership_for(@organization).reload.welcome_message_dismissed_at

    visit organization_organization_root_path(@organization)
    assert_text "Welcome to Acme Welcome"
    assert_no_selector "[data-welcome-message]"

    find("aside a[aria-label='Welcome message']").click
    assert_selector "[data-welcome-message]", text: "Say hi in #general"
  end
end
