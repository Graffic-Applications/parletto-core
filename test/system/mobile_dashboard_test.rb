require "application_system_test_case"

# On a phone the organization root shows only the sidebar, so a
# Home row at the top of it opens the dashboard, and its back button returns
# to the sidebar. Desktop keeps the dashboard beside the sidebar, without Home.
class MobileDashboardSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390

  def setup
    @created_objects = []
    @user = create_user("mobile-dashboard@example.com", "Mobile Dashboard")
    @organization = create_organization("Mobile Dashboard Org")
    @channel = create_channel("mobile-dashboard-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "Home in the sidebar opens the dashboard on a 390px phone" do
    emulate_phone
    visit organization_organization_root_path(@organization)
    assert_link "mobile-dashboard-room"
    assert_no_text "Welcome to Mobile Dashboard Org"

    find("a[data-sidebar-row]", text: "Home").click
    assert_current_path organization_organization_home_path(@organization)
    assert_text "Welcome to Mobile Dashboard Org"
    assert_text "Unread channels"
    assert_text "Recent threads"

    find("button[aria-label='Back to channels']").click
    assert_current_path organization_organization_root_path(@organization)
    assert_no_text "Welcome to Mobile Dashboard Org"
    assert_link "Home"
  end

  test "desktop shows the dashboard at the organization root and no Home row" do
    visit organization_organization_root_path(@organization)
    assert_text "Welcome to Mobile Dashboard Org"
    assert_link "Your Mentions"
    assert_no_link "Home"
    assert_no_selector "button[aria-label='Back to channels']"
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
end
