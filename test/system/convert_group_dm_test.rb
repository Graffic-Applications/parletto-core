require "application_system_test_case"

# "Convert to a private channel" on a group DM (PCORE-842): one person in a
# three-person DM converts it from the conversation details, and another
# member, with the app open, sees it leave Direct messages and appear under
# Channels, with its history.
class ConvertGroupDmSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("convert-dm-ana@example.com", "Ana Lima")
    @organization = create_organization("Convert DM Org")
    @bo = create_user("convert-dm-bo@example.com", "Bo Reyes")
    @cy = create_user("convert-dm-cy@example.com", "Cy Ortiz")
    [ @bo, @cy ].each { |user| OrganizationMembership.create!(user: user, organization: @organization, role: "member") }
    @group = Channel.find_or_create_dm([ @user.id, @bo.id, @cy.id ], @organization)
    @created_objects << @group
    Message.create!(user: @cy, channel: @group, content: "<div>Kickoff notes</div>")
  end

  def sidebar
    find("nav[aria-label='Channels and direct messages']")
  end

  # The sidebar section titled +title+
  def section(title)
    sidebar.find(:xpath, ".//div[contains(@class, 'gap-4')]/div[./div[1]//*[normalize-space(text())='#{title}']]")
  end

  def group_row
    "a[href='#{organization_organization_channel_path(@organization, @group)}']"
  end

  test "a member converts the group DM and another member's sidebar moves it to Channels" do
    using_session(:bo) do
      log_in_as(@bo)
      await_cable_subscription do
        visit organization_organization_channel_path(@organization, @organization.channels.find_by!(name: "General"))
      end
      section("Direct messages").assert_selector group_row
      # The connect counter is per browser: this one's goes before the next
      remove_cable_connects_script
    end

    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @group) }
    assert_text "Kickoff notes"
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    open_channel_details
    within("[data-testid='channel-details']") { click_button "Convert to a private channel" }
    within("[role='dialog']", text: "Everyone in this conversation becomes a member") do
      assert_field "Channel name", with: "Ana, Bo, Cy"
      fill_in "Channel name", with: "launch plans"
      click_button "Convert"
    end

    # Same page, now the channel, with its history
    assert_selector "button[data-channel-details]", text: "launch plans"
    assert_text "Kickoff notes"
    assert_text "Ana Lima converted this group message to #launch plans"
    section("Channels").assert_selector group_row, text: "launch plans"
    assert @group.reload.private_channel?

    using_session(:bo) do
      section("Channels").assert_selector group_row, text: "launch plans"
      section("Direct messages").assert_no_selector group_row
      section("Channels").find(group_row).click
      assert_text "Kickoff notes"
      assert_text "Ana Lima converted this group message to #launch plans"
    end
  end

  test "a 1:1 DM doesn't offer it" do
    pair = Channel.find_or_create_dm([ @user.id, @bo.id ], @organization)
    @created_objects << pair
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, pair)
    assert_selector "main", style: { transform: "none" }

    open_channel_details
    within("[data-testid='channel-details']") do
      assert_button "Close conversation"
      assert_no_button "Convert to a private channel"
    end
  end
end
