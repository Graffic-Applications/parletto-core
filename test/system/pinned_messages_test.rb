require "application_system_test_case"

# PCORE-128: pin a message from its menu, see the header's Pinned count go up,
# and open a pinned message from the list, even one beyond the first page.
class PinnedMessagesSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("pinned-system@example.com", "Pinned System")
    @organization = create_organization("Pinned Org")
    @channel = create_channel("pinned-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @messages = Array.new(60) do |i|
      Message.create!(user: @user, channel: @channel, content: "<div>History line #{i}</div>")
    end
    Pin.create!(message: @messages[5], channel: @channel, pinned_by: @user, created_at: 1.hour.ago)
    log_in_as(@user)
  end

  test "pins a message from its menu and opens an older pin from the Pinned list" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "button[aria-label='Pinned messages (1)']"

    latest = find("#messages [data-message-id='#{@messages.last.id}']")
    latest.hover
    within(latest) { find("button[aria-label='Pin message']").click }

    assert_selector "button[aria-label='Pinned messages (2)']"
    assert Pin.exists?(message: @messages.last, pinned_by: @user)

    find("button[aria-label='Pinned messages (2)']").click
    within("[aria-label='Pinned messages']") do
      entries = all("li").map(&:text)
      assert_match "History line 59", entries.first
      assert_match "History line 5", entries.second
      assert_match "Pinned by Pinned System", entries.second
      find("li", text: "History line 5\n").click
    end

    assert_selector "#messages [data-message-id='#{@messages[5].id}'][data-link-highlight]", text: "History line 5"
    assert_current_path organization_organization_channel_path(@organization, @channel, message: @messages[5].id)
  end
end
