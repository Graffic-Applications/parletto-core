require "application_system_test_case"

# On a phone the avatar in the top bar opens the You sheet: your status,
# Pause notifications, away and Preferences (PCORE-755)
class YouSheetSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("you-sheet@example.com", "You Sheet")
    @user.update!(status_emoji: "📅", status_text: "In a meeting")
    @organization = create_organization("You Sheet Org")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "the phone avatar opens the You sheet, and pausing from it shows the moon" do
    emulate_phone
    visit organization_path(@organization)
    assert_no_selector "[data-do-not-disturb]"

    find("[data-mobile-org-menu] button[data-you-button]").click
    within("[data-you-sheet]") do
      assert_text "You Sheet"
      assert_selector "a[href='/user/settings/about#status']", text: "In a meeting"
      assert_text "Set yourself as away"
      assert_link "Preferences", href: "/user/settings"
      click_button "Pause notifications"
      click_button "1 hour"
    end

    assert_no_selector "[data-you-sheet]"
    assert_selector "[data-you-button] [data-do-not-disturb]"
    assert_in_delta 1.hour.from_now, @user.reload.notifications_paused_until, 1.minute

    find("[data-mobile-org-menu] button[data-you-button]").click
    within("[data-you-sheet]") do
      assert_text "Notifications paused until"
      click_button "Resume"
    end
    assert_no_selector "[data-do-not-disturb]"
    assert_nil @user.reload.notifications_paused_until
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
  end
end
