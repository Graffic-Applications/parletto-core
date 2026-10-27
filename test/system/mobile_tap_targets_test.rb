require "application_system_test_case"

# PCORE-174: on a phone the channel header, thread header, "View thread" link
# and composer toolbar controls each give a finger at least a 44x44px target,
# and the composer still fits the screen.
class MobileTapTargetsSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390
  MIN = 44

  def setup
    @created_objects = []
    @user = create_user("mobile-tap-targets@example.com", "Mobile Tap Targets")
    @organization = create_organization("Mobile Tap Targets Org")
    @channel = create_channel("mobile-tap-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Tap root text</div>")
    Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>Tap reply text</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "channel header, View thread and composer controls are 44px on a 390px phone" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Tap root text"
    # Wait for useTrixToolbar to strip the stock toolbar down to our 8 buttons
    # and add the send button (PCORE-148).
    assert_selector "form trix-toolbar .trix-button-row .trix-button", count: 8
    assert_selector "form button[aria-label='Send message']"

    assert_tap_targets(
      "button[aria-label='Back to channels']",
      "button[aria-label^='Pinned messages']",
      "button[aria-label='Channel actions']",
      "form trix-toolbar .trix-button-row .trix-button",
      "form button[aria-label='Send message']",
      "form button[aria-label='Create poll']"
    )
    assert_tap_targets("button", text: "View thread (1)")
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, WIDTH
  end

  test "thread header back button is 44px on a 390px phone" do
    emulate_phone
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_text "Tap reply text"

    assert_tap_targets("button[aria-label='Back to channel']")
  end

  # PCORE-176
  test "sidebar section actions and rows are 44px on a 390px phone" do
    emulate_phone
    visit organization_path(@organization)
    assert_selector "aside nav a", text: "mobile-tap-room"
    assert_selector "a[aria-label='Search or create channel']", text: "Browse"

    assert_tap_targets(
      "a[aria-label='Search or create channel']",
      "a[aria-label='New direct message']",
      "aside nav li a"
    )
    assert_tap_targets("[data-mobile-org-menu] button", text: @organization.name)
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, WIDTH
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  # Every element matching each selector (and containing text, if given) is
  # at least MIN x MIN.
  def assert_tap_targets(*selectors, text: nil)
    selectors.each do |selector|
      sizes = page.evaluate_script(<<~JS, selector, text)
        [...document.querySelectorAll(arguments[0])]
          .filter((el) => !arguments[1] || el.textContent.includes(arguments[1]))
          .map((el) => {
            const rect = el.getBoundingClientRect();
            return [Math.round(rect.width), Math.round(rect.height)];
          })
      JS
      assert sizes.any?, "nothing matched #{selector} #{text}"
      small = sizes.reject { |width, height| width >= MIN && height >= MIN }
      assert_empty small, "#{selector} under #{MIN}x#{MIN}: #{sizes.inspect}"
    end
  end
end
