require "application_system_test_case"

# PCORE-245: a new organization's owner gets a "Get started" checklist on the
# dashboard, ticked from real state, which they can dismiss for good.
class GetStartedTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("get-started-owner@example.com", "Get Started Owner")
    @organization = create_organization("Get Started Org")
    log_in_as(@user)
  end

  test "the owner completes a step from the card, then dismisses it" do
    visit organization_organization_root_path(@organization)
    card = find("section[aria-labelledby='get-started-heading']")
    assert_text "Four quick steps to set up your organization. 0 of 4 done."
    assert_selector "[data-step='create_channel'][data-complete='false']"

    card.click_link "Create a channel"
    assert_current_path organization_organization_new_channel_path(@organization)
    fill_in placeholder: "Search channels and direct messages, or create a channel…", with: "kickoff"
    click_button "Create"
    within("[role=dialog]") { click_button "Skip" }
    channel = @organization.channels.find_by!(name: "kickoff")
    assert_current_path organization_organization_channel_path(@organization, channel)

    visit organization_organization_root_path(@organization)
    assert_text "1 of 4 done."
    assert_selector "[data-step='create_channel'][data-complete='true']"
    assert_no_link "Create a channel"

    find("button[aria-label='Dismiss Get started']").click
    assert_no_selector "section[aria-labelledby='get-started-heading']"
    assert_text "Welcome to Get Started Org"

    visit organization_organization_root_path(@organization)
    assert_text "Welcome to Get Started Org"
    assert_no_text "Four quick steps to set up your organization."
    assert @user.organization_membership_for(@organization).get_started_dismissed_at.present?
  end
end
