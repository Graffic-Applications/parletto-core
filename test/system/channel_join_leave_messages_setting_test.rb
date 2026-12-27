require "application_system_test_case"

# Channel details' "Show when people join or leave" (PCORE-825): an owner
# turns it off, after which leaving the channel posts no "left" line, and
# back on. On a 360px phone it is a 44px tap. A member who may not change it
# doesn't see it.
class ChannelJoinLeaveMessagesSettingSystemTest < ApplicationSystemTestCase
  LABEL = "Show when people join or leave".freeze
  SWITCH = "[data-testid='channel-details'] button[role='switch']".freeze

  def setup
    @created_objects = []
    @user = create_user("joinleave-system-owner@example.com", "Olga Owner")
    @member = create_user("joinleave-system-member@example.com", "Bo Member")
    @organization = create_organization("Join Leave System Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("design")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @member, channel: @channel)
    Message.create!(user: @user, channel: @channel, content: "<div>Kickoff notes</div>")
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  test "an owner turns it off in channel details, and then leaving posts no line, and back on" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    open_channel_details
    save_screenshot_if_requested("channel-join-leave-setting-desktop")
    find("#{SWITCH}[aria-checked='true']", text: LABEL).click

    assert_text "People joining or leaving won't be shown in this channel"
    assert_selector "#{SWITCH}[aria-checked='false']", text: LABEL
    assert_not @channel.reload.join_leave_messages_enabled?

    assert_nil ChannelEventMessages.left(user: @member, channel: @channel)
    assert_not @channel.messages.exists?(kind: Message::SYSTEM_LEAVE_KIND)

    find("#{SWITCH}[aria-checked='false']", text: LABEL).click
    assert_text "People joining or leaving will be shown in this channel"
    assert_selector "#{SWITCH}[aria-checked='true']", text: LABEL
    assert @channel.reload.join_leave_messages_enabled?
  end

  test "a member who may not change it doesn't see it" do
    log_in_as(@member)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    open_channel_details
    within("[data-testid='channel-details']") { assert_text "Leave channel" }
    assert_no_selector SWITCH, text: LABEL
  end

  test "on a 360px phone it is a 44px tap that fits the screen" do
    log_in_as(@user)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 360, height: 780, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Kickoff notes"

    find("button[data-channel-details]", text: "design").click
    switch = find("#{SWITCH}[aria-checked='true']", text: LABEL)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("document.querySelector(\"[data-testid='channel-details']\").getAnimations({ subtree: true }).length").zero?
    end

    box = evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return { height: r.height, right: r.right, width: window.innerWidth }; })()", switch)
    assert_operator box["height"], :>=, 44
    assert_operator box["right"], :<=, box["width"]
    save_screenshot_if_requested("channel-join-leave-setting-phone")

    switch.click
    assert_selector "#{SWITCH}[aria-checked='false']", text: LABEL
    assert_not @channel.reload.join_leave_messages_enabled?
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
