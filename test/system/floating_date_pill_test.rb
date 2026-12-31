require "application_system_test_case"

# The floating date pill, as in Slack (PCORE-926): the date divider of the
# day at the top of the message list sticks there while you scroll, without
# its rules, the next day's pushes it away, and it still opens Jump to date.
class FloatingDatePillTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("floating-date@example.com", "Floating Date")
    @organization = create_organization("Floating Date Org")
    @channel = create_channel("floating-date-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)

    today = Time.now.utc.beginning_of_day
    yesterday = today - 1.day
    # Five lines each, so each day is taller than the list
    Array.new(10) { |i| say("Yesterday #{i}", yesterday + 9.hours + i.minutes) }
    Array.new(14) { |i| say("Today #{i}", today + i.minutes) }

    # The browser's days are the server's
    cdp("Emulation.setTimezoneOverride", timezoneId: "UTC")
    log_in_as(@user)
  end

  # The emulation outlives the test in the shared browser
  def teardown
    cdp("Emulation.setTimezoneOverride", timezoneId: "")
    cdp("Emulation.clearDeviceMetricsOverride")
    super
  end

  test "the day at the top floats as a pill, hands over to the next day and opens Jump to date" do
    open_channel

    scroll_into_day("Yesterday")
    pill = stuck_pill("Yesterday")
    assert_in_delta list_top, rect(pill)["top"], 2
    # Just the pill: the rules at its sides are hidden while it floats
    assert_equal 2, pill.all("span.invisible[aria-hidden='true']", visible: :all).size
    # Where the divider would be inline, the start of yesterday, is above the top
    assert_operator page.evaluate_script("arguments[0].parentElement.getBoundingClientRect().top", pill), :<, list_top - 200

    # A message under the floating row still gets its hover toolbar
    message = message_at_top
    message.hover
    toolbar = message.find("[role='toolbar'][aria-label='Message actions']")
    box = rect(toolbar)
    hit = page.evaluate_script(
      "document.elementFromPoint(#{box['left'] + 8}, #{(box['top'] + box['bottom']) / 2}).closest('[role=toolbar]') === arguments[0]",
      toolbar
    )
    assert hit, "the floating pill covers the hover toolbar"

    scroll_list_to("container.scrollHeight")
    pill = stuck_pill("Today")
    assert_in_delta list_top, rect(pill)["top"], 2
    assert_no_selector "#messages [data-date-divider][data-stuck]", text: "Yesterday"

    pill.find("button").click
    assert_selector "[role='menu'][aria-label='Jump to date']"
  end

  test "on a 390px phone the floating pill opens the full-screen Jump to date dialog" do
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 2, mobile: true)
    open_channel

    scroll_into_day("Yesterday")
    pill = stuck_pill("Yesterday")
    assert_in_delta list_top, rect(pill)["top"], 2

    scroll_list_to("container.scrollHeight")
    pill = stuck_pill("Today")
    assert_in_delta list_top, rect(pill)["top"], 2
    pill.find("button").click
    assert_selector "[role='dialog']", text: "Jump to date"
  end

  private

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    within("#messages") { assert_text "Today 13" }
  end

  def say(text, at)
    lines = Array.new(5) { |i| "#{text}, line #{i + 1}" }.join("<br>")
    Message.create!(user: @user, channel: @channel, content: "<div>#{lines}</div>", created_at: at)
  end

  # Two messages into a day: its divider would be above the top
  def scroll_into_day(label)
    divider = find("#messages [data-date-divider]", text: label)
    scroll_list_to(
      "container.scrollTop + args[0].parentElement.getBoundingClientRect().top - " \
      "container.getBoundingClientRect().top + 250",
      divider
    )
  end

  # Again until it holds: the list scrolls itself to the bottom just after
  # it opens (scrollDelayed)
  def scroll_list_to(expression, *args)
    5.times do
      top = page.evaluate_script(
        "((args) => { const container = document.getElementById('messages'); " \
        "container.scrollTop = #{expression}; return container.scrollTop })(arguments)", *args
      )
      sleep 0.4
      return if page.evaluate_script("document.getElementById('messages').scrollTop") == top
    end
    flunk "the list didn't stay scrolled"
  end

  def stuck_pill(label)
    find("#messages [data-date-divider][data-stuck]", text: label)
  end

  def list_top
    page.evaluate_script("document.getElementById('messages').getBoundingClientRect().top")
  end

  # The first message whose top is inside the list, just under the pill
  def message_at_top
    id = page.evaluate_script(<<~JS)
      (() => {
        const top = document.getElementById('messages').getBoundingClientRect().top;
        const rows = [...document.querySelectorAll('#messages [data-message-id]')];
        return rows.find((row) => row.getBoundingClientRect().top >= top + 40).dataset.messageId;
      })()
    JS
    find("#messages [data-message-id='#{id}']")
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def rect(element)
    page.evaluate_script("arguments[0].getBoundingClientRect().toJSON()", element)
  end
end
