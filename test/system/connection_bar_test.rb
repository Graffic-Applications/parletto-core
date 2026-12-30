require "application_system_test_case"

# The strip under the conversation's header while the app isn't live
# (PCORE-875): "You're offline…" without a network, "Connecting…" while the
# cable is down, gone once it is back.
class ConnectionBarSystemTest < ApplicationSystemTestCase
  OFFLINE_TEXT = "You're offline. Messages will send when you reconnect.".freeze

  def setup
    @created_objects = []
    @user = create_user("connection-viewer@example.com", "Connection Viewer")
    @organization = create_organization("Connection Org")
    @author = create_user("connection-author@example.com", "Connection Author")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("connection-room")
    [ @user, @author ].each { |user| user.ensure_membership_in(@channel) }
  end

  def teardown
    network_offline(false) if @went_offline
    super
  end

  test "on the phone, the strip says offline under the header and goes once back online" do
    page.current_window.resize_to(390, 844)
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    assert_selector "main", style: { transform: "none" }
    assert_no_selector "[data-connection-bar]"

    network_offline(true)
    assert_selector "[data-connection-bar='offline']", text: OFFLINE_TEXT
    assert_selector "[role='status']", text: OFFLINE_TEXT, visible: :all
    # Under the channel's header, not over it
    assert evaluate_script(<<~JS), "the strip should sit right under the header"
      (() => {
        const bar = document.querySelector("[data-connection-bar]");
        const header = bar.previousElementSibling;
        return header.tagName === "HEADER" || !!header.querySelector("h1, h2, button");
      })()
    JS

    network_offline(false)
    assert_no_selector "[data-connection-bar]", wait: 15

    message = MessageCreationService.create(params: { content: "<div>Back with you</div>" },
      user: @author, channel: @channel, organization: @organization)
    assert_selector "[data-message-id='#{message.id}']", text: "Back with you", wait: 15
  end

  test "on a computer, a dropped cable reads Connecting… until it reconnects" do
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    assert_selector "main", style: { transform: "none" }
    assert_no_selector "[data-connection-bar]"

    # Left alone, ActionCable reopens 6-15 s after a server close
    connects = evaluate_script("window.__cableConnects")
    ActionCable.server.connections.each { |connection| connection.close(reason: "test", reconnect: true) }
    assert_selector "[data-connection-bar='connecting']", text: "Connecting…"

    # Coming back to the foreground reopens it at once
    await_cable_connects(connects + 1, "reconnect") do
      execute_script("document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))")
    end
    assert_no_selector "[data-connection-bar]"

    message = MessageCreationService.create(params: { content: "<div>Live again</div>" },
      user: @author, channel: @channel, organization: @organization)
    assert_selector "[data-message-id='#{message.id}']", text: "Live again", wait: 15
  end

  private
    def network_offline(offline)
      @went_offline = offline
      page.driver.browser.execute_cdp("Network.enable")
      page.driver.browser.execute_cdp("Network.emulateNetworkConditions",
        offline: offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1)
    end
end
