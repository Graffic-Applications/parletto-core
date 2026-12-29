require "application_system_test_case"

# PCORE-871: a Threads row's own actions, as in Slack's Threads view. On a
# wider screen its "…" (shown on hover) opens a menu; Unfollow thread takes
# the row off the list and the sidebar's count at once, and the toast's Undo
# follows it again. On a phone a long press on the row opens the same
# actions as a sheet. Real touches go through CDP Input.dispatchTouchEvent
# on an emulated 390px iPhone, as in FilesPhoneActionsTest.
class ThreadsRowActionsTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  SHEET = "[data-thread-actions]".freeze

  def setup
    @created_objects = []
    @user = create_user("thread-actions@example.com", "Tara Threads")
    @organization = create_organization("Thread Actions Org")
    @other = create_user("thread-actions-other@example.com", "Otto Other")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("thread-actions")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel).update!(last_read_at: Time.current)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)

    @root = MessageCreationService.create(params: { content: "<div>Who reviews the release?</div>" },
      user: @user, channel: @channel, organization: @organization)
    reply("Me, after lunch")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  def reply(text)
    message = Message.new(content: "<div>#{text}</div>")
    ThreadReplyService.create(message: message, user: @other, channel: @channel, root_message: @root,
      organization: @organization)
    message
  end

  def row
    find("[data-thread-row='#{@root.id}']")
  end

  def threads_link
    find("nav[aria-label='Channels and direct messages'] a[href='#{organization_organization_threads_path(@organization)}']")
  end

  def participation
    ThreadParticipation.find_by!(user: @user, root_message: @root)
  end

  test "Unfollow thread from a row's menu takes it off the list and the sidebar count, and Undo follows it again" do
    visit organization_organization_threads_path(@organization)
    assert_selector "main", style: { transform: "none" }
    row.assert_text "1 new reply"
    within(threads_link) { assert_selector "[data-threads-count]", text: "1" }

    row.hover
    row.find("button[title='Thread in #thread-actions options']").click
    within("[role='menu']") do
      assert_selector "[role='menuitem']", count: 3
      find("[role='menuitem']", text: "Unfollow thread").click
    end

    assert_no_selector "[data-thread-row='#{@root.id}']"
    within(threads_link) { assert_no_selector "[data-threads-count]", visible: :all }
    assert_text "Unfollowed thread"
    assert_equal false, participation.reload.following

    click_button "Undo"
    assert_selector "[data-thread-row='#{@root.id}']", text: "Me, after lunch"
    assert_equal true, participation.reload.following
  end

  test "on a phone, a long press on a row opens its actions as a sheet, and Mark as read reads it in place" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_threads_path(@organization)
    assert_selector "main", style: { transform: "none" }
    row.assert_text "1 new reply"

    # Without a hover, the … shows, 44px
    more = row.find("button[title='Thread in #thread-actions options']")
    assert_operator evaluate_script("arguments[0].getBoundingClientRect().height", more), :>=, 44

    long_press(settled_center_of(row.find("strong", text: "Tara Threads:")))
    sheet = find("#{SHEET}[style*='translateY(0']")
    wait_for_slide_in(sheet)
    sheet.assert_text "Thread in #thread-actions"
    assert_equal [ "Mark as read", "Turn off thread notifications", "Unfollow thread" ],
      sheet.all("button").map(&:text).reject(&:empty?)
    assert_selector "#{SHEET} button[aria-label='Close']"
    assert_operator evaluate_script("arguments[0].getBoundingClientRect().width", sheet), :>=, 390
    save_screenshot_if_requested("threads-phone-actions")

    tap(sheet.find("button", text: "Mark as read"))
    assert_no_selector SHEET
    assert_current_path organization_organization_threads_path(@organization)
    row.assert_no_text "new repl"
    assert_equal 0, participation.reload.unread_count
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def center_of(element)
    evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()", element)
  end

  # Where the element stays: the list can still move as it loads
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

  def long_press((x, y))
    touch("touchStart", x, y)
    sleep 0.7 # past useLongPress's 500ms
    touch("touchEnd", x, y)
  end

  # A finger tap, as a mouse click right after a long press is swallowed
  def tap(element)
    x, y = center_of(element)
    touch("touchStart", x, y)
    touch("touchEnd", x, y)
  end

  # Taps land where the buttons end up once it has slid in
  def wait_for_slide_in(element)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("arguments[0].getAnimations({ subtree: true }).length", element).zero?
    end
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
