require "application_system_test_case"

# Slack's bottom tab bar on a phone (PCORE-878): Home, DMs, Activity and
# You on the channel list, gone inside a conversation and back after it.
# The list ends above it, so its last row can be reached.
class PhoneTabBarTest < ApplicationSystemTestCase
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 " \
               "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36".freeze
  BAR = "nav[data-phone-tab-bar]".freeze

  def setup
    @created_objects = []
    @user = create_user("tab-bar@example.com", "Tab Bar")
    @other = create_user("tab-bar-other@example.com", "Grace Hopper")
    @organization = create_organization("Tab Bar Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("tab-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    Message.create!(user: @other, channel: @channel, content: "<div>Hello from the tab room</div>")
    @dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    Message.create!(user: @other, channel: @dm, content: "<div>A direct hello</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "the bar shows on the channel list, goes inside a channel and comes back" do
    on_phone { visit organization_path(@organization) }
    assert_selector BAR
    assert_selector "#{BAR} a[aria-current='page']", text: "Home"
    # The list ends where the bar starts
    assert_operator evaluate_script(<<~JS), :<=, 1
      document.querySelector("aside [data-pull-to-refresh]").getBoundingClientRect().bottom -
        document.querySelector("nav[data-phone-tab-bar]").getBoundingClientRect().top
    JS

    find("nav a[data-sidebar-row]", text: "tab-room").click
    assert_text "Hello from the tab room"
    assert_no_selector BAR

    find("[data-phone-back]").click
    assert_current_path organization_path(@organization)
    assert_selector BAR
  end

  test "DMs lists the direct messages, Activity and You open from the bar" do
    on_phone { visit organization_path(@organization) }

    find("#{BAR} a", text: "DMs").click
    assert_current_path "/organizations/#{@organization.id}/dms"
    assert_selector "[data-dms-page] a[data-dm-row='#{@dm.id}']", text: "Grace Hopper"
    assert_selector "#{BAR} a[aria-current='page']", text: "DMs"
    assert_selector "[data-dms-page] a", text: "New message"

    find("[data-dms-page] a[data-dm-row='#{@dm.id}']").click
    assert_text "A direct hello"
    assert_no_selector BAR

    visit "/organizations/#{@organization.id}/activity"
    assert_selector "#{BAR} a[aria-current='page']", text: "Activity"

    find("#{BAR} [data-phone-tab='you']").click
    assert_selector "[role='dialog'][aria-modal='true']", text: "Tab Bar"
    assert_no_selector BAR
  end

  # Slack mobile's DMs: each row has a line of its last message (PCORE-880)
  test "a DM's row shows its last message and changes when a new one comes in" do
    await_cable_subscription { on_phone { visit "/organizations/#{@organization.id}/dms" } }
    row = "[data-dms-page] a[data-dm-row='#{@dm.id}']"
    assert_selector "#{row} [data-dm-preview]", text: "A direct hello"
    assert_selector row, text: /1\s+unread message/

    message = Message.create!(user: @other, channel: @dm, content: "<div>See you at <strong>3</strong></div>")
    MessageNotificationService.new(message: message, organization: @organization).broadcast

    assert_selector "#{row} [data-dm-preview]", exact_text: "See you at 3"
    assert_selector "#{row} [data-dm-unread]", text: "Grace Hopper"
    assert_selector row, text: /2\s+unread messages/
    assert_selector "#{row} [data-dm-time]", text: /\d:\d\d/
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    yield
  end
end
