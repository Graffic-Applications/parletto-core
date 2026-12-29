require "application_system_test_case"

# PCORE-786, on a phone:
# - text fields are 16px, or iOS Safari zooms the page in when one gets
#   focus (the sidebar search and Notifications settings were 14px);
# - a field focused on About Me isn't left under the sticky Save bar.
class MobileSettingsFieldsTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("mobile-settings-fields@example.com", "Mobile Settings Fields")
    @organization = create_organization("Mobile Settings Fields Org")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "text fields are 16px on a phone" do
    emulate_phone

    visit organization_organization_root_path(@organization)
    assert_equal "16px", font_size("input[aria-label='Search people, channels and messages']")

    visit "/user/settings/notifications"
    assert_selector "#notification_keyword"
    %w[#notification_keyword #notification_schedule_mode #notification_schedule_start].each do |field|
      assert_equal "16px", font_size(field), field
    end
  end

  test "text fields keep their size on desktop" do
    visit organization_organization_root_path(@organization)
    assert_equal "14px", font_size("input[aria-label='Search people, channels and messages']")
  end

  # PCORE-793: with 16px time fields the second time wrapped onto its own line
  test "the notification schedule's from–to row stays on one line on a phone" do
    [ 360, 390 ].each do |width|
      emulate_phone(width: width)
      visit "/user/settings/notifications"
      assert_selector "#notification_schedule_end"

      layout = page.evaluate_script(<<~JS)
        (() => {
          const section = document.querySelector("section[aria-labelledby='notification-schedule-heading']");
          const content = section.getBoundingClientRect().right - parseFloat(getComputedStyle(section).paddingRight);
          const parts = ["label[for='notification_schedule_start']", "#notification_schedule_start",
                         "label[for='notification_schedule_end']", "#notification_schedule_end"]
            .map((selector) => document.querySelector(selector).getBoundingClientRect());
          const middles = parts.map((box) => Math.round(box.top + box.height / 2));
          // Narrower than its own text, a time field cuts "AM" off
          const clipped = ["#notification_schedule_start", "#notification_schedule_end"].filter((selector) => {
            const field = document.querySelector(selector);
            const width = field.getBoundingClientRect().width;
            field.style.width = "min-content";
            field.style.flex = "none";
            const needed = field.getBoundingClientRect().width;
            field.style.width = field.style.flex = "";
            return needed > width + 0.5;
          });
          return { middles, overflow: Math.round(parts[3].right - content), clipped };
        })()
      JS
      assert_operator layout["middles"].max - layout["middles"].min, :<=, 2,
                      "at #{width}px the from–to row wraps: #{layout['middles'].inspect}"
      assert_operator layout["overflow"], :<=, 0, "at #{width}px the end time sticks out by #{layout['overflow']}px"
      assert_empty layout["clipped"], "at #{width}px the time is cut off"
    end
  end

  test "a field focused on About Me clears the sticky Save bar on a phone" do
    # Short enough that the form scrolls under the bar
    emulate_phone(height: 700)
    visit "/user/settings/about"
    assert_selector "#user_description"

    gap = page.evaluate_script(<<~JS)
      (async () => {
        const field = document.getElementById("user_description");
        const bar = document.querySelector(".sticky.bottom-0");
        // Partly on screen, its lower half under the bar
        const fieldBox = field.getBoundingClientRect();
        field.closest(".overflow-y-auto").scrollTop += fieldBox.top - (bar.getBoundingClientRect().top - fieldBox.height / 2);
        if (field.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top) return "not under the bar to begin with";
        field.focus();
        await new Promise((resolve) => setTimeout(resolve, 300));
        return bar.getBoundingClientRect().top - field.getBoundingClientRect().bottom;
      })()
    JS
    assert_kind_of Numeric, gap, gap.to_s
    assert_operator gap, :>=, 0, "the focused field is #{-gap}px under the Save bar"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone(width: 390, height: 844)
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: width, height: height, deviceScaleFactor: 3, mobile: true)
  end

  # find waits for the field; right after a visit it may not be rendered yet (PCORE-857)
  def font_size(selector)
    find(selector).evaluate_script("getComputedStyle(this).fontSize")
  end
end
