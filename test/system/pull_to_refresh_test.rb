require "application_system_test_case"

# The phone app and an installed web app have no reload, so on a phone a
# pull down at the top of the channel list or the dashboard refetches it in
# place, with no page load (PCORE-727). A desktop pull does nothing. Real
# touches go through CDP Input.dispatchTouchEvent on an emulated 390px
# iPhone, as in MessageLongPressSheetTest.
class PullToRefreshTest < ApplicationSystemTestCase
  LIST = "[data-pull-to-refresh]:has(nav[aria-label='Channels and direct messages'])".freeze
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("pull-refresh@example.com", "Pull Refresh")
    @other = create_user("pull-refresh-other@example.com", "Other Person")
    @organization = create_organization("Pull Refresh Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("before-pull")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "pulling the phone's channel list down refetches it without a page load" do
    emulate_phone
    visit "/organizations/#{@organization.id}"
    within(LIST) { assert_text "before-pull" }
    execute_script("window.__noReload = true")

    # A rename no push told the page about: a phone that missed it
    @channel.update_column(:name, "after-pull")
    pull_down(LIST)

    assert_selector "#{LIST}[data-pull-to-refresh='done']", text: "Updated"
    within(LIST) { assert_text "after-pull" }
    assert evaluate_script("window.__noReload"), "the page reloaded"
    assert_selector "#{LIST}[data-pull-to-refresh='idle']"
  end

  test "pulling the phone's dashboard down refetches it" do
    Message.create!(user: @other, channel: @channel, content: "<div>Unread here</div>")
    emulate_phone
    visit "/organizations/#{@organization.id}/home"
    within("main") { assert_text "#before-pull" }
    assert_selector "main", style: { transform: "none" } # done sliding in
    execute_script("window.__noReload = true")

    @channel.update_column(:name, "after-pull")
    pull_down("main [data-pull-to-refresh]")

    assert_selector "main [data-pull-to-refresh='done']", text: "Updated"
    within("main") { assert_text "#after-pull" }
    assert evaluate_script("window.__noReload"), "the page reloaded"
  end

  test "a desktop pull does nothing" do
    visit "/organizations/#{@organization.id}"
    within(LIST) { assert_text "before-pull" }
    # Every state the list's pull goes through. (Not the list's contents:
    # React Query's own refetches can pick up a change at any time.)
    execute_script(<<~JS)
      window.__pullStates = [];
      const list = document.querySelector("#{LIST}");
      new MutationObserver(() => window.__pullStates.push(list.dataset.pullToRefresh))
        .observe(list, { attributes: true, attributeFilter: ["data-pull-to-refresh"] });
    JS

    pull_down(LIST)

    assert_no_selector "[data-pull-to-refresh='refreshing'], [data-pull-to-refresh='done']", wait: 0.5
    assert_equal [], evaluate_script("window.__pullStates")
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

  # A finger from near the top of the scroller, 240px down, in steps
  def pull_down(selector)
    x, y = evaluate_script(<<~JS)
      (() => {
        const rect = document.querySelector("#{selector}").getBoundingClientRect();
        return [rect.left + rect.width / 2, rect.top + 60];
      })()
    JS
    cdp("Input.dispatchTouchEvent", type: "touchStart", touchPoints: [ { x: x, y: y } ])
    (1..8).each do |step|
      cdp("Input.dispatchTouchEvent", type: "touchMove", touchPoints: [ { x: x, y: y + step * 30 } ])
    end
    cdp("Input.dispatchTouchEvent", type: "touchEnd", touchPoints: [])
  end
end
