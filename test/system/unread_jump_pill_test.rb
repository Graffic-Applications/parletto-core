require "application_system_test_case"

# PCORE-884. A channel with unread messages opens on the "New messages"
# divider; scrolled down past it, a "↑ N new messages" pill at the top of
# the list takes you back to it, as in Slack, and goes once you are there.
class UnreadJumpPillSystemTest < ApplicationSystemTestCase
  PILL = "button[data-unread-jump-pill]".freeze

  def setup
    @created_objects = []
    @user = create_user("unread-jump-reader@example.com", "Jump Reader")
    @organization = create_organization("Unread Jump Org")
    @channel = create_channel("unread-jump-room")
    @poster = create_user("unread-jump-poster@example.com", "Jump Poster")
    OrganizationMembership.create!(user: @poster, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: @poster, channel: @channel)

    # A few lines each, so the 40 unread ones are taller than the list
    messages = 60.times.map do |i|
      Message.create!(user: @poster, channel: @channel, created_at: 2.hours.ago + i.minutes,
                      content: "<div>Jump line #{i + 1}<br>more<br>text</div>")
    end
    # Read up to message 20
    @membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @membership.update!(last_read_at: messages[19].created_at + 1.second)
    @first_unread = messages[20]
    log_in_as(@user)
  end

  # The emulation outlives the test in the shared browser
  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  test "scrolled down past the divider, the pill takes you back to it" do
    open_scrolled_to_bottom
    assert_pill_jumps_to_divider
  end

  test "on a phone the pill sits under the header and takes you back to the divider" do
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 800, deviceScaleFactor: 2, mobile: true)
    open_scrolled_to_bottom

    # Over the list, not the conversation header above it
    pill_top, list_top = page.evaluate_script(<<~JS)
      [document.querySelector("#{PILL}").getBoundingClientRect().top,
       document.getElementById("messages").getBoundingClientRect().top]
    JS
    assert_operator pill_top, :>=, list_top
    assert_pill_jumps_to_divider
  end

  private

  def open_scrolled_to_bottom
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within("#messages") do
      assert_selector "[role='separator'][aria-label='New messages'] + [data-message-id='#{@first_unread.id}']"
    end
    # Opened on the divider: no pill there
    assert_no_selector PILL
    assert_operator divider_offset, :<, near_top

    page.execute_script(<<~JS)
      const list = document.getElementById("messages");
      list.scrollTop = list.scrollHeight;
      list.dispatchEvent(new Event("scroll"));
    JS
    assert_selector PILL, text: "↑ 40 new messages"
  end

  def assert_pill_jumps_to_divider
    find(PILL).click
    assert_no_selector PILL
    assert_until do
      offset = divider_offset
      offset >= 0 && offset < near_top
    end
    # Seen: scrolling back down doesn't bring it back
    page.execute_script(<<~JS)
      const list = document.getElementById("messages");
      list.scrollTop = list.scrollHeight;
    JS
    assert_until { divider_offset.negative? }
    assert_no_selector PILL
  end

  # The divider's top, from the top of the list's view
  def divider_offset
    page.evaluate_script(<<~JS)
      document.querySelector("[data-unread-divider]").getBoundingClientRect().top -
        document.getElementById("messages").getBoundingClientRect().top
    JS
  end

  # Just below the top: under the floating date pill (PCORE-926)
  def near_top
    50 + page.evaluate_script("document.querySelector('[data-date-divider]').offsetHeight")
  end

  def assert_until(timeout: 5)
    deadline = Time.current + timeout
    until yield
      flunk "condition never became true" if Time.current > deadline
      sleep 0.1
    end
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
