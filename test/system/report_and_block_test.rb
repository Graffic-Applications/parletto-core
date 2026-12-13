require "application_system_test_case"

# Report a message from its menu and an admin deletes it from Settings →
# Reports; block someone from a message's menu, see their messages collapse,
# and unblock them from Settings → Blocked people; report a person from
# their profile on the People page.
class ReportAndBlockSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("report-block-owner@example.com", "Olive Owner")
    @organization = create_organization("Report Block Org")
    @me = member("report-block-me@example.com", "Mia Me")
    @pest = member("report-block-pest@example.com", "Pat Pest")
    @channel = create_channel("report-room")
    [ @user, @me, @pest ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    @nasty = Message.create!(user: @pest, channel: @channel, content: "<div>Something nasty</div>")
  end

  def member(email, name)
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    user
  end

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
  end

  test "a member reports a message and an admin deletes it from Settings → Reports" do
    log_in_as(@me)
    open_channel

    choose_message_action(find("#messages [data-message-id='#{@nasty.id}']"), "Report message")
    within("[role='dialog']") do
      assert_text "Report message"
      fill_in "Reason (optional)", with: "Harassment"
      click_button "Report"
    end
    assert_text "Thanks. The organization's admins will review it."
    report = ContentReport.sole
    assert_equal [ @me, @pest, @nasty, "Harassment" ], [ report.reporter, report.reported_user, report.message, report.reason ]

    using_session(:owner) do
      log_in_as(@user)
      visit organization_organization_settings_reports_path(@organization)
      within("[aria-label='Reports'] [data-report-id='#{report.id}']") do
        assert_text "Mia Me reported a message from Pat Pest"
        assert_text "Reason: Harassment"
        assert_text "Something nasty"
        click_button "Delete message"
      end
      within("[role='dialog']") { click_button "Delete message" }
      assert_text "Message deleted and report resolved"
      assert_text "No open reports."

      click_button "Resolved"
      within("[aria-label='Reports']") { assert_text "Resolved by Olive Owner" }
    end

    assert @nasty.reload.deleted?
    assert_equal "resolved", report.reload.status
  end

  test "a member blocks someone from a message, sees their messages collapse, and unblocks them in Settings" do
    log_in_as(@me)
    open_channel

    choose_message_action(find("#messages [data-message-id='#{@nasty.id}']"), "Block Pat Pest")

    assert_text "Blocked Pat Pest"
    nasty = find("#messages [data-message-id='#{@nasty.id}']")
    within(nasty) do
      assert_text "Message from a blocked user"
      assert_no_text "Something nasty"
      click_button "Message from a blocked user"
      assert_text "Something nasty"
    end
    assert UserBlock.exists?(blocker: @me, blocked: @pest)

    visit "/user/settings/blocked"
    within("[aria-label='Blocked people']") do
      assert_text "Pat Pest"
      find("button[aria-label='Unblock Pat Pest']").click
    end
    assert_text "You haven't blocked anyone."
    assert_not UserBlock.exists?(blocker: @me, blocked: @pest)

    open_channel
    within("#messages [data-message-id='#{@nasty.id}']") { assert_text "Something nasty" }
  end

  test "a member reports a person from their profile on the People page" do
    log_in_as(@me)
    visit organization_organization_people_path(@organization)
    assert_selector "main", style: { transform: "none" }

    find("[data-person-row='#{@pest.id}']").find("button", text: "Pat Pest").click
    within("[role='dialog'][aria-label='Pat Pest']") { click_button "Report" }
    within("[role='dialog']", text: "Report Pat Pest") do
      click_button "Report"
    end

    assert_text "Thanks. The organization's admins will review it."
    report = ContentReport.sole
    assert_equal [ @pest, nil ], [ report.reported_user, report.message ]
  end
end
