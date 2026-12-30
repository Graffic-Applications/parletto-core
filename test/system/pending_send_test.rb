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
      # Held until released, then refused: the server never had it
      when :drop
        sleep 0.05 until released
        true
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

  # PCORE-882: what was on its way when the page died comes back on this
  # device as Not sent, and a retry repeats its Idempotency-Key

  # The page dies (a reload, the phone killing it, the app relaunched)
  # while the send is held; its request carries on on the server
  def kill_page
    visit "about:blank"
  end

  def pending_keys
    page.evaluate_script(<<~JS)
      Object.keys(localStorage).filter((k) => k.startsWith("pending:"))
        .flatMap((k) => JSON.parse(localStorage.getItem(k)).map((e) => e.key))
    JS
  end

  # The test cache is a null store; idempotent replies need a real one
  def with_idempotency(&block)
    Rails.stub(:cache, ActiveSupport::Cache::MemoryStore.new, &block)
  end

  test "a send held when the page died comes back as Not sent, and a tap sends it once" do
    with_idempotency do
      phone!
      open_channel
      HeldSend.mode = :drop
      HeldSend.released = false

      send_message("Before the tunnel")
      within(log) { assert_selector "[data-pending-message='sending']", text: "Before the tunnel" }
      assert_equal 1, pending_keys.size

      kill_page
      HeldSend.released = true
      HeldSend.mode = nil
      open_channel
      within(log) do
        assert_selector "[data-pending-message='failed']", text: "Before the tunnel"
        assert_selector "button", text: "Not sent · Tap to retry"
        assert_selector "button", text: "Delete"
      end
      # Not sent again by itself
      sleep 1
      assert_equal [ "Already here" ], texts

      within(log) { click_button "Not sent · Tap to retry" }
      within(log) do
        assert_no_selector "[data-pending-message]"
        assert_selector "[data-message-id]", text: "Before the tunnel", count: 1
      end
      assert_equal [ "Already here", "Before the tunnel" ], texts
      assert_empty pending_keys
    end
  end

  test "a send the server had before the page died is not posted twice by the retry" do
    with_idempotency do
      phone!
      open_channel
      HeldSend.mode = :hold
      HeldSend.released = false

      send_message("Already through")
      within(log) { assert_selector "[data-pending-message='sending']", text: "Already through" }

      kill_page
      # The held request completes on the server; the page never hears it
      HeldSend.released = true
      Timeout.timeout(10) { sleep 0.05 until texts.include?("Already through") }

      open_channel
      within(log) do
        assert_selector "[data-message-id]", text: "Already through", count: 1
        assert_selector "[data-pending-message='failed']", text: "Already through"
      end

      within(log) { click_button "Not sent · Tap to retry" }
      within(log) do
        assert_no_selector "[data-pending-message]"
        assert_selector "[data-message-id]", text: "Already through", count: 1
      end
      assert_equal [ "Already here", "Already through" ], texts
      assert_empty pending_keys
    end
  end

  test "the sidebar row of a conversation with a Not sent message shows the draft pencil" do
    open_channel
    page.execute_script("window.__pendingSendBudgetMs = 1000")
    HeldSend.mode = :fail
    send_message("Pencil me")
    within(log) { assert_selector "[data-pending-message='failed']", text: "Pencil me", wait: 10 }
    kill_page
    open_channel
    within(log) { assert_selector "[data-pending-message='failed']", text: "Pencil me" }
    assert_selector "[data-testid='draft-marker']", count: 1
  end
end
