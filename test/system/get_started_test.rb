require "application_system_test_case"

# A new organization's owner gets a "Get started" checklist on the
# dashboard, ticked from real state, which they can dismiss for good.
class GetStartedTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("get-started-owner@example.com", "Get Started Owner")
    @organization = create_organization("Get Started Org")
    log_in_as(@user)
  end

  test "Create a channel opens the channel search saying how to create one" do
    visit organization_organization_root_path(@organization)
    find("section[aria-labelledby='get-started-heading']").click_link "Create a channel"

    assert_current_path organization_organization_new_channel_path(@organization)
    search = find_field(placeholder: "Search or type a new channel name…")
    assert_equal "quick-switcher-create-hint", search[:"aria-describedby"]
    within("#quick-switcher-create-hint") { assert_text "Type a name to create a channel" }
    assert_selector "[role=option]", text: "General"

    search.fill_in with: "kickoff"
    assert_text 'Create Channel "kickoff"'
    assert_no_text "Type a name to create a channel"
  end

  test "the owner completes a step from the card, then dismisses it" do
    visit organization_organization_root_path(@organization)
    card = find("section[aria-labelledby='get-started-heading']")
    assert_text "Five quick steps to set up your organization. 0 of 5 done."
    assert_selector "[data-step='create_channel'][data-complete='false']"

    card.click_link "Create a channel"
    assert_current_path organization_organization_new_channel_path(@organization)
    fill_in placeholder: "Search or type a new channel name…", with: "kickoff"
    click_button "Create"
    within("[role=dialog]") { click_button "Skip" }
    channel = @organization.channels.find_by!(name: "kickoff")
    assert_current_path organization_organization_channel_path(@organization, channel)

    visit organization_organization_root_path(@organization)
    assert_text "1 of 5 done."
    assert_selector "[data-step='create_channel'][data-complete='true']"
    assert_no_link "Create a channel"

    find("button[aria-label='Dismiss Get started']").click
    assert_no_selector "section[aria-labelledby='get-started-heading']"
    assert_text "Welcome to Get Started Org"

    visit organization_organization_root_path(@organization)
    assert_text "Welcome to Get Started Org"
    assert_no_text "quick steps to set up your organization."
    assert @user.organization_membership_for(@organization).get_started_dismissed_at.present?
  end

  test "invite waits for someone to join; set up email shows while SMTP is missing" do
    OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "get-started-invitee@example.com")

    ApplicationMailer.stub(:configured?, false) do
      visit organization_organization_root_path(@organization)
      card = find("section[aria-labelledby='get-started-heading']")
      assert_text "Six quick steps to set up your organization. 0 of 6 done."
      assert_equal %w[invite_team set_up_email create_channel send_message notifications organization_icon],
        card.all("[data-step]").map { |step| step["data-step"] }
      within("[data-step='invite_team'][data-complete='false']") { assert_text "1 invitation pending" }
      assert_selector "[data-step='notifications'][data-complete='false'] a[href='/user/settings/notifications']"
      assert_selector "[data-step='set_up_email'][data-complete='false'] a[target='_blank']",
        text: "Set up email so invitations and password resets reach people"
    end

    teammate = create_user("get-started-teammate@example.com", "Get Started Teammate")
    OrganizationMembership.create!(user: teammate, organization: @organization, role: "member")

    visit organization_organization_root_path(@organization)
    assert_text "2 of 6 done."
    assert_selector "[data-step='invite_team'][data-complete='true']"
    assert_selector "[data-step='set_up_email'][data-complete='true']"
    assert_no_link "Invite your team"
    assert @organization.get_started_steps.find_by!(step: "invite_team").completed_at.present?
    assert @organization.get_started_steps.find_by!(step: "set_up_email").completed_at.present?
  end
end
