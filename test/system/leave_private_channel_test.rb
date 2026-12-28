require "application_system_test_case"

# Leaving a private channel asks first, as in Slack: "Leave #name? You won't
# be able to rejoin unless a member invites you." (PCORE-834). From the
# channel details on a computer and from the long-press sheet on a phone.
# A public channel still leaves at once.
class LeavePrivateChannelTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  SHEET = "[data-channel-actions]".freeze
  LEAVE_DIALOG = "[role='dialog']:not(#{SHEET})".freeze

  def setup
    @created_objects = []
    @user = create_user("leave-private@example.com", "Leave Private")
    @other = create_user("leave-private-other@example.com", "Stays Behind")
    @organization = create_organization("Leave Private Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @hidden_room = create_channel("hidden-room")
    @hidden_room.update!(kind: :private_channel)
    @open_room = create_channel("open-room")
    [ @hidden_room, @open_room ].each do |channel|
      [ @user, @other ].each { |u| ChannelMembership.find_or_create_by!(user: u, channel: channel) }
    end
    Message.create!(user: @user, channel: @hidden_room, content: "<div>My note</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "computer: Leave in a private channel's details asks; Cancel stays, Leave channel leaves" do
    open_channel(@hidden_room)
    leave_from_details

    within(LEAVE_DIALOG) do
      assert_selector "h2", exact_text: "Leave #hidden-room?"
      assert_text "You won't be able to rejoin unless a member invites you."
      assert_text "Your messages will stay in the channel."
    end
    save_screenshot_if_requested("leave-private-channel-computer")
    within(LEAVE_DIALOG) { click_button "Cancel" }
    assert_no_selector "[role='dialog']"
    assert_current_path organization_organization_channel_path(@organization, @hidden_room)
    assert member?(@hidden_room)

    leave_from_details
    within(LEAVE_DIALOG) { click_button "Leave channel" }
    assert_text "You have left the channel"
    assert_current_path "/organizations/#{@organization.id}"
    assert_no_selector "nav a", text: "hidden-room"
    assert_not member?(@hidden_room)
    assert Message.exists?(channel: @hidden_room, user: @user)
  end

  test "computer: a public channel leaves at once" do
    open_channel(@open_room)
    leave_from_details

    assert_text "You have left the channel"
    assert_current_path "/organizations/#{@organization.id}"
    assert_no_selector "[role='dialog']"
    assert_not member?(@open_room)
  end

  test "phone: Leave in a private channel's long-press sheet closes the sheet and asks, full screen" do
    open_sidebar_on_phone

    open_sheet(row(@hidden_room))
    tap(find(SHEET).find("button", exact_text: "Leave channel"))
    assert_no_selector SHEET
    dialog = find(LEAVE_DIALOG)
    dialog.assert_selector "h2", exact_text: "Leave #hidden-room?"
    # Fills the screen, with 44px buttons
    assert_equal [ 390, 844 ], evaluate_script(
      "(() => { const r = arguments[0].getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()",
      dialog
    )
    %w[Cancel Leave\ channel].each do |label|
      height = evaluate_script("arguments[0].getBoundingClientRect().height", dialog.find("button", exact_text: label))
      assert_operator height, :>=, 44
    end
    save_screenshot_if_requested("leave-private-channel-phone")

    dialog.find("button", exact_text: "Cancel").click
    assert_no_selector "[role='dialog']"
    assert_selector "nav a", text: "hidden-room"
    assert member?(@hidden_room)

    open_sheet(row(@hidden_room))
    tap(find(SHEET).find("button", exact_text: "Leave channel"))
    find(LEAVE_DIALOG).find("button", exact_text: "Leave channel").click
    assert_no_selector "nav a", text: "hidden-room"
    assert_no_selector "[role='dialog']"
    assert_not member?(@hidden_room)

    # A public one still leaves from the sheet without asking
    open_sheet(row(@open_room))
    tap(find(SHEET).find("button", exact_text: "Leave channel"))
    assert_no_selector "nav a", text: "open-room"
    assert_no_selector "[role='dialog']"
    assert_not member?(@open_room)
  end

  private

  def member?(channel)
    ChannelMembership.exists?(user: @user, channel: channel)
  end

  def open_channel(channel)
    visit organization_organization_channel_path(@organization, channel)
    assert_selector "button[data-channel-details]", text: channel.name
    assert_selector "main", style: { transform: "none" }
  end

  def leave_from_details
    find("button[data-channel-details]").click
    within("[role='dialog']") { click_button "Leave channel" }
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_sidebar_on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit "/organizations/#{@organization.id}"
    assert_selector "nav a", text: "hidden-room"
  end

  def row(channel)
    find("nav a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  def center_of(element)
    evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()", element)
  end

  # Rows above arrive late and push the list down: wait until the row stays put
  def settled_center_of(element)
    previous = nil
    Timeout.timeout(Capybara.default_max_wait_time) do
      loop do
        current = center_of(element)
        return current if current == previous

        previous = current
        sleep 0.2
      end
    end
  end

  def touch(type, x, y)
    points = type == "touchEnd" ? [] : [ { x: x, y: y } ]
    cdp("Input.dispatchTouchEvent", type: type, touchPoints: points)
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end

  # A finger tap, as a mouse click right after a long press is swallowed
  def tap(element)
    x, y = center_of(element)
    touch("touchStart", x, y)
    touch("touchEnd", x, y)
  end

  # Long-press, then wait for the sheet to finish sliding up
  def open_sheet(element)
    x, y = settled_center_of(element)
    touch("touchStart", x, y)
    sleep 0.7 # past useLongPress's 500ms
    touch("touchEnd", x, y)
    sheet = find("#{SHEET}[style*='translateY(0']")
    sheet.assert_selector "button:not([disabled])", text: /\A(Un)?mute /i
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("arguments[0].getAnimations().length", sheet).zero?
    end
  end
end
