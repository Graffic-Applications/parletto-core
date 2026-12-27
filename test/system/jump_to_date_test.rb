require "application_system_test_case"

# "Jump to date" (PCORE-823): a date divider's menu loads the history around
# the first message of a day in the user's time zone and highlights it, from
# a popup menu on a desktop and a full-screen dialog on a 360px phone.
class JumpToDateTest < ApplicationSystemTestCase
  # Nine hours ahead of UTC, so the local day and the UTC one differ
  TIME_ZONE = "Asia/Tokyo"

  def setup
    @created_objects = []
    @user = create_user("jump-to-date@example.com", "Jump To Date")
    @organization = create_organization("Jump To Date Org")
    @channel = create_channel("jump-to-date-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)

    today = ActiveSupport::TimeZone[TIME_ZONE].now.beginning_of_day
    yesterday = today - 1.day
    Array.new(5) { |i| say("Older line #{i}", yesterday - 3.days + i.minutes) }
    # Late on the day before yesterday locally, though yesterday in UTC
    say("Day before, late", yesterday - 30.minutes)
    @first_yesterday = say("Yesterday, first", yesterday + 30.minutes)
    say("Yesterday, later", yesterday + 10.hours)
    # More than a page today, so yesterday isn't loaded at first
    Array.new(60) { |i| say("Today line #{i}", today + i.seconds) }

    cdp("Emulation.setTimezoneOverride", timezoneId: TIME_ZONE)
    log_in_as(@user)
  end

  # The emulation outlives the test in the shared browser
  def teardown
    cdp("Emulation.setTimezoneOverride", timezoneId: "")
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  test "Yesterday from a date divider's menu jumps to yesterday's first message and highlights it" do
    visit organization_organization_channel_path(@organization, @channel)
    within("#messages") { assert_text "Today line 59" }
    assert_no_text "Yesterday, first"

    find("[data-date-divider] button", text: "Today").click
    within("[role='menu'][aria-label='Jump to date']") do
      find("[role='menuitem']", exact_text: "Yesterday").click
    end

    within("#messages") do
      assert_selector "[data-message-id='#{@first_yesterday.id}'][data-link-highlight]", text: "Yesterday, first"
      assert_selector "[data-date-divider] button", text: "Yesterday"
      assert_text "Day before, late"
    end
    assert_no_selector "[role='menu']"

    click_on "Jump to latest messages"
    within("#messages") { assert_text "Today line 59" }
  end

  test "on a 360px phone the menu is a full-screen dialog with 44px choices" do
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 360, height: 740, deviceScaleFactor: 2, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    within("#messages") { assert_text "Today line 59" }

    divider_button = find("[data-date-divider] button", text: "Today")
    assert_operator rect(divider_button)["height"], :>=, 44
    divider_button.click

    dialog = find("[role='dialog']", text: "Jump to date")
    box = rect(dialog)
    assert_equal [ 0, 0, 360 ], [ box["left"], box["top"], box["right"] ].map(&:round)
    %w[Most\ recent Today Yesterday Last\ week Last\ month Jump].each do |label|
      button = dialog.find("button", exact_text: label)
      assert_on_screen(button)
      assert_operator rect(button)["height"], :>=, 44, "#{label} is too short"
    end
    assert_on_screen(dialog.find("input[type='date']"))
    assert_equal 360, page.evaluate_script("document.documentElement.scrollWidth")

    dialog.find("button", exact_text: "Yesterday").click

    assert_no_selector "[role='dialog']"
    assert_selector "#messages [data-message-id='#{@first_yesterday.id}'][data-link-highlight]", text: "Yesterday, first"
  end

  private

  def say(text, at)
    Message.create!(user: @user, channel: @channel, content: "<div>#{text}</div>", created_at: at)
  end

  def rect(element)
    page.evaluate_script("arguments[0].getBoundingClientRect().toJSON()", element)
  end

  def assert_on_screen(element)
    box = rect(element)
    width, height = page.evaluate_script("[innerWidth, innerHeight]")
    assert box["top"] >= 0 && box["bottom"] <= height && box["left"] >= 0 && box["right"] <= width,
      "#{element.text.inspect} off screen: #{box.inspect} in #{width}x#{height}"
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
