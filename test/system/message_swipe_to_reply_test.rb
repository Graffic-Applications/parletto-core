require "application_system_test_case"

# Slack's swipe to reply: on a phone, a message dragged to the right past
# the threshold opens its thread with the reply composer focused. A short
# drag leaves the channel as it was, and a long press still opens the
# message sheet (PCORE-844). Real touches go through CDP
# Input.dispatchTouchEvent on an emulated 390px Android phone.
class MessageSwipeToReplyTest < ApplicationSystemTestCase
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 " \
               "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36".freeze
  WIDTH = 390
  SHEET = "[role='dialog'][aria-modal='true']".freeze
  REPLY_COMPOSER = "trix-editor[aria-label='Reply in thread']".freeze

  def setup
    @created_objects = []
    @user = create_user("swipe-reply@example.com", "Swipe Reply")
    @other = create_user("swipe-other@example.com", "Other Person")
    @organization = create_organization("Swipe Reply Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("swipe-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @message = Message.create!(user: @other, channel: @channel, content: "<div>Swipe me to reply</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "a swipe to the right opens the thread with its reply composer focused" do
    open_channel_on_phone
    x, y = text_of(@message)

    swipe(x, y, 80) do
      # Mid-swipe: the row follows the finger, up to the cap, and the
      # reply icon shows at the left edge
      assert_selector "#{message_selector(@message)} [data-swipe-reply-icon='ready']"
      assert_row_transform "translateX(72px)"
      save_screenshot_if_requested("swipe-to-reply-mid")
    end

    assert_current_path(%r{/threads/#{@message.id}})
    reply_composer = find(REPLY_COMPOSER)
    page.document.synchronize do
      raise Capybara::ExpectationNotMet, "reply composer not focused" unless page.active_element == reply_composer
    end
    assert_row_transform ""
  end

  test "a short swipe snaps back and leaves the channel as it was" do
    open_channel_on_phone
    x, y = text_of(@message)
    path = current_path

    swipe(x, y, 30)

    assert_no_selector REPLY_COMPOSER, wait: 0.5
    assert_equal path, current_path
    assert_no_selector SHEET, wait: 0
    assert_selector "#{message_selector(@message)} [data-swipe-reply-icon='idle']", visible: :all
    assert_row_transform ""
  end

  test "a long press still opens the message sheet" do
    open_channel_on_phone
    x, y = text_of(@message)

    touch("touchStart", x, y)
    sleep 0.7 # past useLongPress's 500ms
    touch("touchEnd", x, y)

    find(SHEET).assert_selector "button", text: "Reply in thread"
    assert_no_selector REPLY_COMPOSER, wait: 0
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_channel_on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Swipe me to reply"
    wait_for_still_row
  end

  # The list settles (scrolls to the bottom, the slide-in ends) after it
  # renders; a touch on a moving row misses, and a scroll under a long
  # press cancels it
  def wait_for_still_row
    readings = []
    Timeout.timeout(Capybara.default_max_wait_time) do
      until readings.size >= 4 && readings.last(4).uniq.size == 1
        readings << text_of(@message)
        sleep 0.2
      end
    end
  end

  # The last move lands on the next frame
  def assert_row_transform(expected)
    page.document.synchronize do
      actual = evaluate_script("document.querySelector(\"#{message_selector(@message)}\").style.transform")
      raise Capybara::ExpectationNotMet, "row transform #{actual.inspect}, not #{expected.inspect}" unless actual == expected
    end
  end

  def message_selector(message)
    "article[data-message-id='#{message.id}']"
  end

  # A point on the message's first line of text
  def text_of(message)
    evaluate_script(<<~JS)
      (() => {
        const prose = document.querySelector("#{message_selector(message)} .prose");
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
  # lets go. The first step clears the 10px slop at once: a finger still
  # inside it after 500ms is a long press, and CDP calls are slow under load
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
