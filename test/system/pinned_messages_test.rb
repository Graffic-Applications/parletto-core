require "application_system_test_case"

# Pin a message from its menu, see the count in the channel details'
# Pinned tab go up, and open a pinned message from the list, even one beyond the first page.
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

  # The pins are in the Pinned tab of the channel details, opened from its
  # name, with the count above the list; the header has no pin icon or menu
  # (PCORE-733, PCORE-780)
  def assert_pinned_item(count)
    assert_no_selector "button[aria-label^='Pinned messages']"
    open_pinned(count)
    find("body").send_keys(:escape)
    assert_no_selector "[data-testid='channel-details']"
  end

  def open_pinned(count)
    open_channel_details("Pinned")
    within("[data-testid='channel-details']") { assert_text(/\b#{count} pinned messages?\b/) }
  end

  test "pins a message from its menu and opens an older pin from the Pinned list" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_pinned_item(1)

    latest = find("#messages [data-message-id='#{@messages.last.id}']")
    choose_message_action(latest, "Pin to channel")

    # The pin POST is async; the marker only shows once it has saved and the
    # pins have been refetched (PCORE-860)
    assert_selector "#messages [data-message-id='#{@messages.last.id}'][data-pinned]", text: "Pinned by Pinned System"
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

  # "N Pinned" starts the bookmarks bar while anything is pinned, and opens
  # the pins; choosing one jumps to it (PCORE-931)
  test "the N Pinned pill appears on a pin, opens the list and jumps to the message, and goes on unpin" do
    Pin.where(channel: @channel).delete_all
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_selector "[data-message-id='#{@messages.last.id}']"
    assert_no_selector "[data-testid='channel-pinned-pill']"

    choose_message_action(find("#messages [data-message-id='#{@messages[57].id}']"), "Pin to channel")
    pill = find("[data-testid='channel-bookmarks-bar'] button[aria-label='1 pinned message']", text: "1 Pinned")
    within("[data-testid='channel-bookmarks-bar']") do
      assert_equal pill, all("button, a").first
    end

    # Scrolled away first, so the jump has somewhere to go
    execute_script("document.getElementById('messages').scrollTop = 0")
    pill.click
    within("[data-testid='pinned-messages-flyout']") do
      assert_text "1 pinned message"
      find("li", text: "History line 57").click
    end
    assert_no_selector "[data-testid='pinned-messages-flyout']"
    highlighted = find("#messages [data-message-id='#{@messages[57].id}'][data-link-highlight]", text: "History line 57")
    assert evaluate_script(<<~JS, highlighted)
      (() => {
        const box = arguments[0].getBoundingClientRect();
        const list = document.getElementById("messages").getBoundingClientRect();
        return box.bottom > list.top && box.top < list.bottom;
      })()
    JS

    # Escape closes the list without leaving the channel
    find("[data-testid='channel-pinned-pill']").click
    assert_selector "[data-testid='pinned-messages-flyout']"
    find("body").send_keys(:escape)
    assert_no_selector "[data-testid='pinned-messages-flyout']"

    choose_message_action(find("#messages [data-message-id='#{@messages[57].id}']"), "Unpin from channel")
    assert_no_selector "[data-testid='channel-pinned-pill']"
    assert_selector "[data-testid='channel-bookmarks-bar']", exact_text: "Add bookmark"
  end

  test "on a phone the pill is the bar's only item and opens the pins as a bottom sheet" do
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "[data-message-id='#{@messages.last.id}']"

    within("[data-testid='channel-bookmarks-bar']") do
      assert_equal [ "1 Pinned" ], all("button, a").map(&:text)
    end
    find("[data-testid='channel-pinned-pill']").click
    within("[data-testid='pinned-messages-flyout'][aria-modal='true']") do
      find("li", text: "History line 5").click
    end
    assert_selector "#messages [data-message-id='#{@messages[5].id}'][data-link-highlight]", text: "History line 5"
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
