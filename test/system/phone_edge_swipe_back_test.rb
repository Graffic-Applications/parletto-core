require "application_system_test_case"

# Slack's swipe back on a phone: a finger that starts at the left edge and
# drags right goes back one level, from a channel to the sidebar and from a
# thread to its channel. One that starts further in is left to what is
# under it, so on a message it still swipes to reply (PCORE-867). Real
# touches go through CDP Input.dispatchTouchEvent on an emulated 390px
# Android phone.
class PhoneEdgeSwipeBackTest < ApplicationSystemTestCase
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 " \
               "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36".freeze
  WIDTH = 390
  HEIGHT = 844
  REPLY_COMPOSER = "trix-editor[aria-label='Reply in thread']".freeze

  def setup
    @created_objects = []
    @user = create_user("edge-swipe@example.com", "Edge Swipe")
    @other = create_user("edge-other@example.com", "Other Person")
    @organization = create_organization("Edge Swipe Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("edge-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @message = Message.create!(user: @other, channel: @channel, content: "<div>Swipe me from the middle</div>")
    @reply = Message.create!(user: @other, channel: @channel, thread_root: @message, content: "<div>A reply in the thread</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "a swipe from the left edge of a channel goes back to the sidebar, even over a message" do
    on_phone { visit organization_organization_channel_path(@organization, @channel) }
    assert_text "Swipe me from the middle"
    wait_for_settled_main
    # On the message's row: the edge is the swipe back's, not the reply's.
    # 12px in, as a CDP touch at 4px lands on <html>, not on the row
    _, y = text_of(@message)

    swipe(12, y, 140) do
      # Mid-swipe: the channel follows the finger, up to the cap
      assert_main_translate "96px"
      # ...and the message row stays put, with no reply icon behind it
      assert_selector "article[data-message-id='#{@message.id}'] [data-swipe-reply-icon='idle']", visible: :all, wait: 0
      assert_equal "", evaluate_script("document.querySelector(\"article[data-message-id='#{@message.id}']\").style.transform")
      save_screenshot_if_requested("edge-swipe-back-mid")
    end

    assert_current_path organization_path(@organization)
    assert_selector "nav a[data-sidebar-row]", text: "edge-room"
    assert_no_selector "main"
    assert_no_selector REPLY_COMPOSER, wait: 0
  end

  test "a swipe from the left edge of a thread goes back to its channel" do
    on_phone { visit organization_organization_channel_thread_path(@organization, @channel, @message) }
    assert_text "A reply in the thread"
    wait_for_settled_main

    swipe(12, HEIGHT / 2, 140)

    assert_current_path organization_organization_channel_path(@organization, @channel)
    assert_no_text "A reply in the thread"
    assert_text "Swipe me from the middle"
  end

  test "a short swipe from the edge snaps back and stays in the channel" do
    on_phone { visit organization_organization_channel_path(@organization, @channel) }
    assert_text "Swipe me from the middle"
    wait_for_settled_main

    swipe(12, HEIGHT / 2, 50)

    assert_main_translate ""
    assert_equal organization_organization_channel_path(@organization, @channel), current_path
    assert_selector "main"
  end

  test "a swipe that starts further in does not go back, and on a message still replies" do
    on_phone { visit organization_organization_channel_path(@organization, @channel) }
    assert_text "Swipe me from the middle"
    wait_for_settled_main
    _, y = text_of(@message)

    swipe(120, y, 80)

    assert_current_path(%r{/threads/#{@message.id}})
    assert_selector REPLY_COMPOSER
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: HEIGHT, deviceScaleFactor: 3, mobile: true)
    yield
  end

  # The phone's slide-in moves main for 300ms after it mounts, and the list
  # scrolls to the bottom under it: touch it only once both hold still
  def wait_for_settled_main
    assert_selector "main", style: { transform: "none" }
    readings = []
    Timeout.timeout(Capybara.default_max_wait_time) do
      until readings.size >= 4 && readings.last(4).uniq.size == 1
        readings << text_of(@message)
        sleep 0.2
      end
    end
  end

  # The last move lands on the next frame
  def assert_main_translate(expected)
    page.document.synchronize do
      actual = evaluate_script("document.querySelector('main')?.style.translate ?? ''")
      raise Capybara::ExpectationNotMet, "main translate #{actual.inspect}, not #{expected.inspect}" unless actual.split.first.to_s == expected
    end
  end

  # A point on the message's first line of text
  def text_of(message)
    evaluate_script(<<~JS)
      (() => {
        const prose = document.querySelector("article[data-message-id='#{message.id}'] .prose");
        if (!prose) return null;
        const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node && node.textContent.trim() === "") node = walker.nextNode();
        const range = document.createRange();
        range.setStart(node, 0);
        range.setEnd(node, 2);
        const rect = range.getBoundingClientRect();
        return [rect.left + rect.width / 2, rect.top + rect.height / 2];
      })()
    JS
  end

  def touch(type, x, y)
    points = type == "touchEnd" ? [] : [ { x: x, y: y } ]
    cdp("Input.dispatchTouchEvent", type: type, touchPoints: points)
  end

  # A finger dragged dx to the right in steps; the block runs before it
  # lets go. The first step clears the 10px slop at once, before a long
  # press could fire under load
  def swipe(x, y, dx)
    touch("touchStart", x, y)
    [ 12, *(1..4).map { |step| dx * step / 4.0 } ].uniq.each { |at| touch("touchMove", x + at, y) }
    yield if block_given?
    touch("touchEnd", x + dx, y)
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
