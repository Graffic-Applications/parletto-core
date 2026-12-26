require "application_system_test_case"

# Pin a message from its menu, see the Pinned count in the header's
# three-dot menu go up,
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

  # Pinned messages is an item in the channel header's three-dot menu, with
  # the count in its label; the header has no pin icon (PCORE-733)
  def assert_pinned_item(count)
    assert_no_selector "button[aria-label^='Pinned messages']"
    find("button[aria-label='Channel actions']").click
    assert_selector "button[aria-label='Pinned messages (#{count})']"
    find("button[aria-label='Channel actions']").click
  end

  def open_pinned(count)
    find("button[aria-label='Channel actions']").click
    find("button[aria-label='Pinned messages (#{count})']").click
  end

  test "pins a message from its menu and opens an older pin from the Pinned list" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_pinned_item(1)

    latest = find("#messages [data-message-id='#{@messages.last.id}']")
    choose_message_action(latest, "Pin to channel")

    assert Pin.exists?(message: @messages.last, pinned_by: @user)
    assert_pinned_item(2)

    open_pinned(2)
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

  test "a pin shows live in another member's open channel: the marker, the line and the list entry" do
    bruno = create_user("pinned-bruno@example.com", "Bruno Pin")
    OrganizationMembership.create!(user: bruno, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: bruno, channel: @channel)
    latest = @messages.last

    using_session(:bruno) do
      log_in_as(bruno)
      await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
      remove_cable_connects_script
      assert_selector "#messages [data-message-id='#{latest.id}']", text: "History line 59"
      assert_no_selector "[data-testid='pinned-marker']"
    end

    visit organization_organization_channel_path(@organization, @channel)
    choose_message_action(find("#messages [data-message-id='#{latest.id}']"), "Pin to channel")
    assert_selector "#messages [data-message-id='#{latest.id}'][data-pinned]", text: "Pinned by Pinned System"

    using_session(:bruno) do
      assert_selector "#messages [data-message-id='#{latest.id}'][data-pinned] [data-testid='pinned-marker']",
        text: "Pinned by Pinned System"
      assert_selector "#messages [data-system-message='system_pin']",
        text: "Pinned System pinned a message to this channel"

      open_pinned(2)
      within("[aria-label='Pinned messages']") do
        assert_match "History line 59", all("li").first.text
      end
    end
  end
end
