require "application_system_test_case"

# Channel details' "Change to a private channel" (PCORE-828): an owner
# confirms it, after which the channel shows its lock and a "made this
# channel private" line. Someone outside it who has it open loses it live.
# On a phone the details are full screen and the row is a 44px tap.
class ChannelMakePrivateSystemTest < ApplicationSystemTestCase
  LABEL = "Change to a private channel".freeze
  DETAILS = "[data-testid='channel-details']".freeze

  def setup
    @created_objects = []
    @user = create_user("mkpriv-system-owner@example.com", "Ana Owner")
    @member = create_user("mkpriv-system-member@example.com", "Bo Member")
    @outsider = create_user("mkpriv-system-outsider@example.com", "Cy Outsider")
    @organization = create_organization("Make Private System Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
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

  test "an owner confirms it in channel details, and the channel turns private" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    open_channel_details
    save_screenshot_if_requested("channel-make-private-details-desktop")
    find("#{DETAILS} button", text: LABEL).click

    within("[role='dialog']", text: "Change #design to a private channel?") do
      assert_text "Only its current members will see it and its history."
      assert_text "It can't be made public again."
      save_screenshot_if_requested("channel-make-private-confirm-desktop")
      click_button "Change to private"
    end

    assert_text "#design is now a private channel"
    assert_text "Ana Owner made this channel private"
    assert @channel.reload.private_channel?

    open_channel_details
    within(DETAILS) do
      assert_text "Leave channel"
      assert_no_text LABEL
    end
  end

  test "Cancel leaves it public" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    open_channel_details
    find("#{DETAILS} button", text: LABEL).click
    within("[role='dialog']", text: "Change #design to a private channel?") { click_button "Cancel" }

    assert_no_selector "[role='dialog']"
    assert @channel.reload.public_channel?
  end

  test "a member who isn't an owner doesn't see it" do
    log_in_as(@member)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    open_channel_details
    within(DETAILS) do
      assert_text "Leave channel"
      assert_no_text LABEL
    end
  end

  test "someone outside it with it open loses it as it goes private" do
    log_in_as(@outsider)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    assert_text "Kickoff notes"
    assert_button "Join"

    using_session(:owner) do
      log_in_as(@user)
      visit organization_organization_channel_path(@organization, @channel)
      assert_selector "main", style: { transform: "none" }
      open_channel_details
      find("#{DETAILS} button", text: LABEL).click
      click_button "Change to private"
      assert_text "#design is now a private channel"
    end

    assert_text "#design is now a private channel"
    assert_no_text "Kickoff notes"
    assert_no_current_path organization_organization_channel_path(@organization, @channel)
  end

  test "on a 360px phone the details are full screen and the row is a 44px tap" do
    log_in_as(@user)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 360, height: 780, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Kickoff notes"

    find("button[data-channel-details]", text: "design").click
    row = find("#{DETAILS} button", text: LABEL)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("document.querySelector(\"#{DETAILS}\").getAnimations({ subtree: true }).length").zero?
    end

    box = evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return { height: r.height, right: r.right, width: window.innerWidth }; })()", row)
    assert_operator box["height"], :>=, 44
    assert_operator box["right"], :<=, box["width"]
    save_screenshot_if_requested("channel-make-private-phone")

    row.click
    within("[role='dialog']", text: "Change #design to a private channel?") do
      rights = all("button").map { |button| evaluate_script("arguments[0].getBoundingClientRect().right", button) }
      assert rights.all? { |right| right <= 360 }, "buttons past the screen's edge: #{rights}"
      save_screenshot_if_requested("channel-make-private-confirm-phone")
      click_button "Change to private"
    end

    assert_text "#design is now a private channel"
    assert @channel.reload.private_channel?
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
