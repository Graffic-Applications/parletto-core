require "application_system_test_case"

# On a phone /user/settings is the settings list alone, so no row is the
# current page. On a desktop it opens About Me beside the list, which stays
# highlighted (PCORE-799).
class SettingsListCurrentPageTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  NAV = "nav[aria-label='Account settings']".freeze

  def setup
    @created_objects = []
    @user = create_user("settings-current@example.com", "Settings Current")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "on a phone the settings list highlights no row" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit user_settings_path

    within NAV do
      assert_link "About Me"
      assert_link "Notifications"
      assert_no_selector "a[aria-current='page']"
    end

    # Open About Me and come back: the list still highlights nothing
    within(NAV) { click_link "About Me" }
    assert_field "Display Name"
    assert_selector "main", style: { transform: "none" }, wait: 10
    page.go_back
    assert_current_path user_settings_path
    within NAV do
      assert_link "About Me"
      assert_no_selector "a[aria-current='page']"
    end
  end

  test "on a desktop About Me is highlighted while it is open" do
    cdp("Emulation.setDeviceMetricsOverride", width: 1280, height: 800, deviceScaleFactor: 1, mobile: false)
    visit user_settings_path
    assert_field "Display Name"
    within NAV do
      assert_selector "a[aria-current='page']", count: 1, text: "About Me"
    end

    within(NAV) { click_link "Notifications" }
    within NAV do
      assert_selector "a[aria-current='page']", count: 1, text: "Notifications"
    end

    within(NAV) { click_link "About Me" }
    assert_current_path user_settings_about_path
    within NAV do
      assert_selector "a[aria-current='page']", count: 1, text: "About Me"
    end
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
