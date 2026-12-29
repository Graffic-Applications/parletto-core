require "application_system_test_case"

# On a phone, a long press on a channel or DM in the sidebar list opens a
# sheet under its name, as in Slack: Mark as read, Star, Mute,
# Notifications and Leave channel (PCORE-787). A tap still opens it. Real
# touches go through CDP Input.dispatchTouchEvent on an emulated 390px
# iPhone, as in MessageLongPressSheetTest.
class SidebarLongPressSheetTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  SHEET = "[data-channel-actions]".freeze

  def setup
    @created_objects = []
    @user = create_user("sidebar-sheet@example.com", "Sidebar Sheet")
    @other = create_user("sidebar-sheet-other@example.com", "Other Person")
    @organization = create_organization("Sidebar Sheet Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @quiet, @busy = %w[quiet-room busy-room].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    # A mention, so the row has a number to clear
    message = Message.create!(user: @other, channel: @busy, content: "<div>Look here</div>")
    Mention.create!(message: message, user: @user)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "long press, Star: the row moves to Starred; Mark as read clears the badge; a tap still opens it" do
    open_sidebar_on_phone

    open_sheet(row(@quiet))
    sheet = find(SHEET)
    sheet.assert_selector "h3", exact_text: "#quiet-room"
    [ "Star", "Mute channel", "All messages", "Only mentions", "Nothing", "Leave channel" ].each do |label|
      sheet.assert_selector "button", text: label
    end
    sheet.assert_no_selector "button", text: "Mark as read"
    # Slack-size tap targets
    sheet.all("button").each do |button|
      assert_operator evaluate_script("arguments[0].getBoundingClientRect().height", button), :>=, 44
    end
    # The long press opened neither the channel nor the small menu
    assert_current_path "/organizations/#{@organization.id}"
    assert_no_selector "[data-sidebar-row-menu]"
    save_screenshot_if_requested("sidebar-long-press-sheet")

    tap(sheet.find("button", exact_text: "Star"))
    assert_no_selector SHEET
    within(section("Starred")) { assert_link "quiet-room" }
    assert_current_path "/organizations/#{@organization.id}"
    assert @user.channel_memberships.find_by(channel: @quiet).reload.starred_at.present?

    assert_selector "nav a:has(span.sr-only)", text: /busy-room\s*1/
    open_sheet(row(@busy))
    tap(find(SHEET).find("button", exact_text: "Mark as read"))
    assert_no_selector SHEET
    assert_no_selector "nav a:has(span.sr-only)", text: /busy-room/
    assert_current_path "/organizations/#{@organization.id}"

    tap(row(@busy))
    assert_current_path organization_organization_channel_path(@organization, @busy)
  end

  test "Mute, a notification level and Leave channel, from the sheet" do
    open_sidebar_on_phone
    membership = @user.channel_memberships.find_by(channel: @quiet)

    open_sheet(row(@quiet))
    tap(find(SHEET).find("button", exact_text: "Only mentions"))
    assert_no_selector SHEET
    assert_text "Notifying you of mentions only"
    assert_equal "mentions", membership.reload.notification_level

    open_sheet(row(@quiet))
    find(SHEET).assert_selector "button[aria-checked='true']", text: "Only mentions"
    tap(find(SHEET).find("button", exact_text: "Mute channel"))
    assert_no_selector SHEET
    assert_text "Channel muted"
    assert_equal "muted", membership.reload.notification_level

    open_sheet(row(@quiet))
    find(SHEET).assert_selector "button[disabled]", text: "Only mentions"
    tap(find(SHEET).find("button", exact_text: "Leave channel"))
    assert_no_selector SHEET
    assert_no_selector "nav a", text: "quiet-room"
    assert_nil ChannelMembership.find_by(user: @user, channel: @quiet)
  end

  # PCORE-841: a muted row is dimmed and goes below the unmuted ones
  test "Mute from the sheet dims the row and moves it last; Unmute puts it back" do
    open_sidebar_on_phone
    # A-Z ignoring case, on SQLite and PostgreSQL alike (PCORE-856)
    assert_channel_names %w[busy-room General quiet-room]

    open_sheet(row(@busy))
    tap(find(SHEET).find("button", exact_text: "Mute channel"))
    assert_no_selector SHEET
    assert_selector "nav a[data-sidebar-muted]", text: "busy-room"
    assert_channel_names %w[General quiet-room busy-room]
    # Its mention badge stays
    assert_selector "nav a[data-sidebar-muted]:has(span.sr-only)", text: /busy-room\s*, muted\s*1/
    save_screenshot_if_requested("sidebar-muted-row-phone")

    open_sheet(row(@busy))
    tap(find(SHEET).find("button", exact_text: "Unmute channel"))
    assert_no_selector SHEET
    assert_no_selector "nav a[data-sidebar-muted]"
    assert_channel_names %w[busy-room General quiet-room]
    assert_equal "all", @user.channel_memberships.find_by(channel: @busy).reload.notification_level
  end

  private

  # The Channels rows top to bottom, waiting for them to match
  def assert_channel_names(expected)
    names = nil
    Timeout.timeout(Capybara.default_max_wait_time) do
      loop do
        names = section("Channels").all("[data-sidebar-label]", wait: false).map(&:text)
        break if names == expected

        sleep 0.1
      end
    end
  rescue Timeout::Error
    assert_equal expected, names
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_sidebar_on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit "/organizations/#{@organization.id}"
    assert_selector "nav a", text: "quiet-room"
  end

  def row(channel)
    find("nav a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  def section(title)
    find(:xpath, "//nav//div[div/div[contains(@class, 'uppercase') and normalize-space()='#{title}']]")
  end

  def center_of(element)
    evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()", element)
  end

  # Rows above (Threads, Saved, Drafts) arrive late and push the list down:
  # wait until the row stays put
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

  # Long-press, then wait for the sheet to finish sliding up, so taps land
  # where its buttons end up
  def open_sheet(element)
    x, y = settled_center_of(element)
    touch("touchStart", x, y)
    sleep 0.7 # past useLongPress's 500ms
    touch("touchEnd", x, y)
    sheet = find("#{SHEET}[style*='translateY(0']")
    # Mute waits for the channel's own level
    sheet.assert_selector "button:not([disabled])", text: /\A(Un)?mute /i
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("arguments[0].getAnimations().length", sheet).zero?
    end
  end
end
