require "application_system_test_case"

# PCORE-137: on a phone the channel and thread composers fit the viewport, with
# the send button fully visible and no horizontal page scroll.
class MobileComposerLayoutSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("mobile-composer-system@example.com", "Mobile Composer System")
    @organization = create_organization("Mobile Composer Org")
    @channel = create_channel("mobile-composer-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Mobile root text</div>")
    Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>Mobile reply text</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  [ 390, 360 ].each do |width|
    test "the channel composer fits a #{width}px touch screen" do
      emulate_phone(width)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "Mobile root text"

      assert_composer_fits("form:has(trix-editor[input^='message_content_'])", width)
    end

    test "the thread composer fits a #{width}px touch screen" do
      emulate_phone(width)
      visit organization_organization_channel_thread_path(@organization, @channel, @root)
      assert_text "Mobile reply text"

      assert_composer_fits("form:has(trix-editor[input^='thread_message_content_'])", width)
    end
  end

  # The toolbar buttons only narrow when the row is short of space.
  test "the toolbar buttons keep their full width on a desktop screen" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Mobile root text"
    # Trix renders its stock 14-button toolbar first; useTrixToolbar strips it
    # down to our 8 in a timeout after trix-initialize. Wait for that before
    # measuring, or a slow machine measures the stock toolbar (PCORE-148).
    assert_selector "form trix-toolbar .trix-button-row .trix-button", count: 8
    # The channel pane also slides in on a full page load (PCORE-192). Mid-slide
    # the fractional translateX makes a 32px button measure 31.99997 (PCORE-187),
    # so measure once the pane is at rest.
    assert_selector "main", style: { transform: "none" }

    widths = page.evaluate_script(<<~JS)
      [...document.querySelectorAll("form trix-toolbar .trix-button-row .trix-button")]
        .map((button) => button.getBoundingClientRect().width)
    JS
    assert_equal 8, widths.size
    assert widths.all? { |width| width == 32 }, "toolbar buttons narrowed on desktop: #{widths.inspect}"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone(width)
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: width, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  # The toolbar, editor and send button all end inside the viewport, and the
  # send button is what a tap at its centre lands on. Retried like other
  # Capybara assertions while the toolbar is customised after mount.
  def assert_composer_fits(form_selector, width)
    within(form_selector) { assert_selector "button[aria-label='Send message']" }

    layout = nil
    page.document.synchronize do
      layout = composer_layout(form_selector)
      raise Capybara::ExpectationNotMet, "composer overflows: #{layout.inspect}" unless fits?(layout, width)
    end
    assert_equal width, layout["innerWidth"]
  end

  def fits?(layout, width)
    layout["innerWidth"] == width &&
      layout["scrollWidth"] <= width &&
      layout["rights"].values.all? { |right| right <= width } &&
      layout["sendLeft"] >= 0 &&
      layout["sendTappable"]
  end

  def composer_layout(form_selector)
    page.evaluate_script(<<~JS, form_selector)
      (function(formSelector) {
        const form = document.querySelector(formSelector);
        const right = (el) => Math.round(el.getBoundingClientRect().right * 10) / 10;
        const send = form.querySelector("button[aria-label='Send message']");
        const rect = send.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return {
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          rights: {
            form: right(form),
            toolbar: right(form.querySelector("trix-toolbar")),
            editor: right(form.querySelector("trix-editor")),
            send: right(send),
          },
          sendLeft: rect.left,
          sendTappable: send.contains(hit),
        };
      })(arguments[0])
    JS
  end
end
