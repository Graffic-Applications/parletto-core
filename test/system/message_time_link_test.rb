require "application_system_test_case"

# A message's time is its link, as in Slack (PCORE-912): hovering shows the
# full date and time, a click or a tap opens the channel at the message and
# highlights it.
class MessageTimeLinkTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("time-link-ana@example.com", "Ana Time")
    @bo = create_user("time-link-bo@example.com", "Bo Time")
    @organization = create_organization("Time Link Org")
    OrganizationMembership.create!(user: @bo, organization: @organization, role: "member")
    @channel = create_channel("time-link-room")
    [ @user, @bo ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    # Different authors, so each message has its own header time
    @first = Message.create!(user: @bo, channel: @channel, content: "<div>The linked one</div>")
    Message.create!(user: @user, channel: @channel, content: "<div>A reply below</div>")
    Message.create!(user: @bo, channel: @channel, content: "<div>The newest one</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "clicking a message's time opens its link with the message highlighted; its title is the full date" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    link = find("[data-message-id='#{@first.id}'] [data-message-time] a[data-message-permalink]")
    created = @first.created_at.in_time_zone(browser_time_zone)
    assert_includes link[:title], created.strftime("%A")
    assert_includes link[:title], created.year.to_s
    assert_equal link[:title], link["aria-label"]

    link.click

    assert_selector "[data-message-id='#{@first.id}'][data-link-highlight]", text: "The linked one"
    assert_equal "message=#{@first.id}", URI.parse(current_url).query
    assert_equal organization_organization_channel_path(@organization, @channel), URI.parse(current_url).path
  end

  test "on a 390px phone a tap on the time opens the message link" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "The newest one"

    link = find("[data-message-id='#{@first.id}'] [data-message-time] a[data-message-permalink]")
    x, y = settled_point { center_of(link) }
    touch("touchStart", x, y)
    touch("touchEnd", x, y)

    assert_selector "[data-message-id='#{@first.id}'][data-link-highlight]", text: "The linked one"
    assert_equal "message=#{@first.id}", URI.parse(current_url).query
  end

  private

  def browser_time_zone
    evaluate_script("Intl.DateTimeFormat().resolvedOptions().timeZone")
  end

  def center_of(element)
    evaluate_script(<<~JS, element)
      (() => { const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()
    JS
  end

  # Once the phone's <main> slide-in is done and two reads agree
  def settled_point
    previous = nil
    Timeout.timeout(Capybara.default_max_wait_time) do
      loop do
        at_rest = evaluate_script("getComputedStyle(document.querySelector('main')).transform") == "none"
        current = at_rest ? yield : nil
        return current if current && current == previous

        previous = current
        sleep 0.1
      end
    end
  end

  def touch(type, x, y)
    points = type == "touchEnd" ? [] : [ { x: x, y: y } ]
    cdp("Input.dispatchTouchEvent", type: type, touchPoints: points)
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
