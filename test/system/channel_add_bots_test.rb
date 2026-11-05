require "application_system_test_case"

# PCORE-347: the Add people step after creating a channel lists the
# organization's active bots with people, and a bot picked there is a member
# like a person, shown with its BOT badge in the members list.
class ChannelAddBotsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("add-bots-sys-owner@example.com", "Olive Owner")
    @organization = create_organization("Add Bots System Org")
    @member = create_user("add-bots-sys-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    Bot.build_for(organization: @organization, created_by: @user, name: "Spar agent").save!
    revoked = Bot.build_for(organization: @organization, created_by: @user, name: "Spare old bot")
    revoked.save!
    revoked.revoke!
  end

  test "a member creates a private channel, adds a bot in Add people and sees it in the members" do
    log_in_as(@member)
    visit organization_organization_new_channel_path(@organization)
    fill_in placeholder: "Search channels and direct messages, or create a channel…", with: "bot-room"
    check "Make this channel private"
    click_button "Create"

    within("[role=dialog]") do
      assert_text "Add People to Channel"
      fill_in placeholder: "Type a name…", with: "Spa"
      within("[aria-label='People and bots to add']") do
        assert_no_text "Spare old bot"
        find("button", text: "Spar agent").click
      end
      assert_selector "span", text: "Spar agent", exact_text: false
      click_button "Add People"
    end

    channel = @organization.channels.find_by!(name: "bot-room")
    assert_current_path organization_organization_channel_path(@organization, channel)
    find("button[aria-label='Channel actions']").click
    click_button "Members"
    within("ul[aria-label='Channel members']") do
      assert_selector "li", text: "Spar agent"
      within("li", text: "Spar agent") { assert_selector "[data-testid='bot-badge']" }
    end
    assert channel.channel_memberships.exists?(user: User.find_by!(name: "Spar agent", bot: true))
  end
end
