require "application_system_test_case"

# On an iPhone with a notch the app shell stays inside the safe area: the
# channel header clears the notch or status bar, the composer clears the
# home indicator, and held sideways neither side runs under the notch.
# Chrome stands in the iPhone's env(safe-area-inset-*) values.
class IphoneSafeAreaSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  # iPhone 15, in CSS pixels
  PORTRAIT = { width: 393, height: 659, insets: { top: 59, right: 0, bottom: 34, left: 0 } }.freeze
  LANDSCAPE = { width: 734, height: 343, insets: { top: 0, right: 59, bottom: 21, left: 59 } }.freeze

  def setup
    @created_objects = []
    @user = create_user("safe-area-system@example.com", "Safe Area System")
    @organization = create_organization("Safe Area Org")
    @channel = create_channel("safe-area-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    Message.create!(user: @user, channel: @channel, content: "<div>Safe area text</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.setSafeAreaInsetsOverride", insets: {})
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  { "portrait" => PORTRAIT, "landscape" => LANDSCAPE }.each do |orientation, screen|
    test "the channel header and composer stay inside the safe area in #{orientation}" do
      emulate_iphone(screen)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "Safe area text"
      assert_selector "main", style: { transform: "none" }

      insets = screen[:insets]
      layout = shell_layout
      assert_equal screen[:height], layout["viewport"]["height"]
      shell = layout["shell"]
      assert_equal [ insets[:top], screen[:height] - insets[:bottom], insets[:left], screen[:width] - insets[:right] ],
        shell.values_at("top", "bottom", "left", "right"), "the app shell isn't the safe area: #{layout.inspect}"
      assert_operator layout["header"]["top"], :>=, insets[:top], "header under the notch: #{layout.inspect}"
      assert_operator layout["composer"]["bottom"], :<=, screen[:height] - insets[:bottom],
        "composer under the home indicator: #{layout.inspect}"
      [ layout["main"], layout["composer"] ].each do |box|
        assert_operator box["left"], :>=, insets[:left], "content under the notch: #{layout.inspect}"
        assert_operator box["right"], :<=, screen[:width] - insets[:right], "content under the notch: #{layout.inspect}"
      end
      assert_equal [ screen[:width], screen[:height] ], layout["scroll"], "the page itself scrolls: #{layout.inspect}"
    end
  end

  test "a desktop screen has no safe-area padding" do
    cdp("Emulation.setDeviceMetricsOverride", width: 1280, height: 800, deviceScaleFactor: 1, mobile: false)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Safe area text"

    assert_equal "0px", evaluate_script("getComputedStyle(document.body).padding")
    assert_equal 800, evaluate_script("Math.round(document.body.getBoundingClientRect().height)")
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_iphone(screen)
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: screen[:width], height: screen[:height], deviceScaleFactor: 3, mobile: true)
    cdp("Emulation.setSafeAreaInsetsOverride", insets: screen[:insets])
  end

  def shell_layout
    evaluate_script(<<~JS)
      (function() {
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) };
        };
        const main = document.querySelector("main");
        const heading = [...main.querySelectorAll("h1, h2")].find((el) => el.getClientRects().length);
        return {
          viewport: { width: innerWidth, height: innerHeight },
          shell: box(document.getElementById("react-root")),
          main: box(main),
          header: box(heading),
          composer: box(document.querySelector("form:has(trix-editor[input^='message_content_'])")),
          scroll: [document.scrollingElement.scrollWidth, document.scrollingElement.scrollHeight],
        };
      })()
    JS
  end
end
