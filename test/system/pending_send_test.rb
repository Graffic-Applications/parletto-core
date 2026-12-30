require "application_system_test_case"

# A message sent on a dead or flaky connection stays in the list as
# "Sending…" until the server has it, and reads "Not sent · Tap to retry"
# when it can't go, instead of bouncing back into the composer (PCORE-874)
class PendingSendSystemTest < ApplicationSystemTestCase
  # Holds the send, as a slow network would, or answers 503 as a server
  # that is down would, until the test lets it through
  module HeldSend
    mattr_accessor :mode, :released

    def self.gate
      case mode
      when :hold
        deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 15
        sleep 0.05 until released || Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
        false
      when :fail then true
      else false
      end
    end

    def create
      return head(:service_unavailable) if HeldSend.gate

      super
    end

    def replies
      return head(:service_unavailable) if HeldSend.gate

      super
    end
  end
  Api::V1::MessagesController.prepend(HeldSend)

  def setup
    @created_objects = []
    @user = create_user("pending-send@example.com", "Pending Sender")
    @organization = create_organization("Pending Send Org")
    @channel = create_channel("pending-send")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    Message.create!(user: @user, channel: @channel, content: "<div>Already here</div>")
    log_in_as(@user)
  end

  def teardown
    HeldSend.mode = nil
    HeldSend.released = false
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  def phone!
    @phone = true
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: 412, height: 915, deviceScaleFactor: 3, mobile: true)
  end

  def open_channel
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    assert_selector "main", style: { transform: "none" }
    within(log) { assert_text "Already here" }
  end

  def log
    find("[role='log'][aria-label='Messages in #pending-send']")
  end

  def composer
    find("trix-editor[aria-label='Message #pending-send']")
  end

  # On a phone Enter is a new line: the send button sends
  def send_message(text)
    composer.click
    composer.send_keys(text)
    if @phone
      find("form:has(trix-editor[aria-label='Message #pending-send']) [data-trix-send-button]").click
    else
      page.send_keys(:enter)
    end
  end

  def texts
    @channel.messages.order(:id).map { |m| m.content.to_plain_text.strip }
  end

  [ :desktop, :phone ].each do |viewport|
    test "a held send shows as Sending… and becomes the message once (#{viewport})" do
      phone! if viewport == :phone
      open_channel
      HeldSend.mode = :hold
      HeldSend.released = false

      send_message("Through the tunnel")
      within(log) do
        assert_selector "[data-pending-message='sending']", text: "Through the tunnel"
        assert_selector "[data-pending-message='sending']", text: "Sending…"
        assert_text "Pending Sender"
      end
      # The composer stays clear for the next message
      assert_selector "trix-editor[aria-label='Message #pending-send']", text: /\A\s*\z/

      HeldSend.released = true
      within(log) do
        assert_no_selector "[data-pending-message]"
        assert_selector "[data-message-id]", text: "Through the tunnel", count: 1
      end
      assert_equal [ "Already here", "Through the tunnel" ], texts
    end

    test "a send the server keeps failing reads Not sent · Tap to retry, and a tap sends it (#{viewport})" do
      phone! if viewport == :phone
      open_channel
      page.execute_script("window.__pendingSendBudgetMs = 2500")
      HeldSend.mode = :fail

      send_message("Out of signal")
      within(log) { assert_selector "[data-pending-message='sending']", text: "Out of signal" }
      within(log) do
        assert_selector "[data-pending-message='failed']", text: "Out of signal", wait: 10
        assert_selector "button", text: "Not sent · Tap to retry"
        assert_selector "button", text: "Delete"
      end
      assert_selector "trix-editor[aria-label='Message #pending-send']", text: /\A\s*\z/
      assert_equal [ "Already here" ], texts

      HeldSend.mode = nil
      within(log) { click_button "Not sent · Tap to retry" }
      within(log) do
        assert_no_selector "[data-pending-message]"
        assert_selector "[data-message-id]", text: "Out of signal", count: 1
      end
      assert_equal [ "Already here", "Out of signal" ], texts
    end
  end

  test "Delete drops a message that wasn't sent" do
    open_channel
    page.execute_script("window.__pendingSendBudgetMs = 1000")
    HeldSend.mode = :fail

    send_message("Never mind")
    within(log) { click_button "Delete", wait: 10 }
    within(log) { assert_no_text "Never mind" }
    assert_equal [ "Already here" ], texts
  end

  test "a reply sent offline waits as Sending… in the thread and goes when back online" do
    root = @channel.messages.first
    open_channel
    find("[data-message-id='#{root.id}']").hover
    find("[data-message-id='#{root.id}'] button[aria-label='Reply in thread']").click
    reply_box = find("trix-editor[aria-label='Reply in thread']")

    page.driver.browser.execute_cdp("Network.enable")
    page.driver.browser.execute_cdp("Network.emulateNetworkConditions", offline: true, latency: 0,
      downloadThroughput: -1, uploadThroughput: -1)
    begin
      reply_box.click
      reply_box.send_keys("Sent from the lift")
      page.send_keys(:enter)
      assert_selector "[data-pending-message='sending']", text: "Sent from the lift"
      sleep 3
      assert_selector "[data-pending-message='sending']", text: "Sent from the lift"
      assert_equal 0, root.reload.replies.count
    ensure
      page.driver.browser.execute_cdp("Network.emulateNetworkConditions", offline: false, latency: 0,
        downloadThroughput: -1, uploadThroughput: -1)
    end

    assert_no_selector "[data-pending-message]", wait: 10
    assert_selector "[data-message-id]", text: "Sent from the lift", count: 1
    assert_equal [ "Sent from the lift" ], root.reload.replies.map { |m| m.content.to_plain_text.strip }
  end
end
