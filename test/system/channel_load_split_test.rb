require "application_system_test_case"

# Opening a channel used to replace the whole page with "Loading channel..."
# until its messages came. The header and the composer now show at once
# from the sidebar's entry, and only the messages pane waits (PCORE-732).
class ChannelLoadSplitSystemTest < ApplicationSystemTestCase
  SIDEBAR = "nav[aria-label='Channels and direct messages']".freeze

  # Holds a channel's own request and its history's, as a slow network
  # would, until the test lets them through
  module HeldChannel
    mattr_accessor :channel_id, :released

    def self.hold_if(id)
      return unless id.to_i == channel_id

      deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 15
      sleep 0.05 until released || Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
    end

    module Show
      def show
        HeldChannel.hold_if(params[:id])
        super
      end
    end

    module Index
      def index
        HeldChannel.hold_if(params[:channel_id])
        super
      end
    end
  end
  Api::V1::ChannelsController.prepend(HeldChannel::Show)
  Api::V1::MessagesController.prepend(HeldChannel::Index)

  def setup
    @created_objects = []
    @user = create_user("load-split@example.com", "Load Split")
    @organization = create_organization("Load Split Org")
    @start = create_channel("load-split-start")
    @slow = create_channel("load-split-slow")
    [ @start, @slow ].each { |channel| ChannelMembership.find_or_create_by!(user: @user, channel: channel) }
    Message.create!(user: @user, channel: @slow, content: "<div>Already here</div>")
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @start) }
  end

  def teardown
    HeldChannel.channel_id = nil
    HeldChannel.released = false
    super
  end

  test "the header and the composer show before the messages, and a message sent meanwhile isn't lost" do
    HeldChannel.released = false
    HeldChannel.channel_id = @slow.id
    within(SIDEBAR) { click_link "load-split-slow" }

    # Both requests are still held: only the messages pane is loading
    assert_selector "h2 [data-channel-details]", text: "load-split-slow"
    composer = find("trix-editor[aria-label='Message #load-split-slow']")
    assert_text "Loading messages..."
    assert_no_text "Loading channel..."
    assert_no_text "Already here"

    # The composer works at once; the message goes out and the composer empties
    composer.click
    composer.send_keys("Sent while loading")
    page.send_keys(:enter)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 10
    until @slow.messages.count == 2
      flunk "the message was never posted" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.1
    end
    assert_selector "trix-editor[aria-label='Message #load-split-slow']", text: /\A\s*\z/
    assert_text "Loading messages..."

    HeldChannel.released = true
    within("[role='log'][aria-label='Messages in #load-split-slow']") do
      assert_text "Already here"
      assert_text "Sent while loading", count: 1
    end
    assert_no_text "Loading messages..."
    # The same composer, still there
    assert_selector "trix-editor[aria-label='Message #load-split-slow']", count: 1
    assert_equal [ "Already here", "Sent while loading" ], @slow.messages.order(:id).map { |m| m.content.to_plain_text.strip }
  end

  test "on a phone, opening a channel's address shows its header and composer while its messages load" do
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: 412, height: 915, deviceScaleFactor: 3, mobile: true)
    HeldChannel.released = false
    HeldChannel.channel_id = @slow.id
    visit organization_organization_channel_path(@organization, @slow)

    assert_selector "h2 [data-channel-details]", text: "load-split-slow"
    assert_selector "trix-editor[aria-label='Message #load-split-slow']"
    assert_text "Loading messages..."
    assert_no_text "Already here"

    HeldChannel.released = true
    within("[role='log'][aria-label='Messages in #load-split-slow']") { assert_text "Already here" }
    assert_no_text "Loading messages..."
  ensure
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: false)
  end
end
