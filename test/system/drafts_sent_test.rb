require "application_system_test_case"

# The Drafts page's Sent tab (PCORE-816): the user's own messages in the
# organization, newest first, each opening the message in its channel or
# thread.
class DraftsSentSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  REPLY_COMPOSER = "trix-editor[aria-label='Reply in thread']".freeze
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  ROWS = "[aria-label='Sent messages'] li".freeze

  def setup
    @created_objects = []
    @user = create_user("drafts-sent@example.com", "Drafts Sent")
    @other = create_user("drafts-sent-other@example.com", "Sent Other")
    @organization = create_organization("Drafts Sent Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("sent-room")
    [ @user, @other ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    @root = Message.create!(user: @other, channel: @channel, content: "<div>Their question</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "a channel message and a thread reply sent from the composers are listed, and a row opens its message" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    composer = find(COMPOSER)
    composer.click
    composer.send_keys("Hello from the channel", :enter)
    assert_selector "[data-message-id]", text: "Hello from the channel"
    sent = Message.find_by!(user: @user, thread_root_id: nil)

    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    reply_composer = find(REPLY_COMPOSER)
    reply_composer.click
    reply_composer.send_keys("My answer in the thread", :enter)
    assert_selector "[data-message-id]", text: "My answer in the thread"
    reply = Message.find_by!(user: @user, thread_root: @root)

    visit organization_organization_drafts_path(@organization)
    assert_selector "main", style: { transform: "none" }
    find("[role='tab']", text: "Sent").click

    assert_selector "[role='tab'][aria-selected='true']", text: "Sent"
    assert_selector ROWS, count: 2
    rows = all(ROWS)
    assert_match(/\A#sent-room\nin thread\n·\n.+ ago\nMy answer in the thread\z/, rows[0].text)
    assert_match(/\A#sent-room\n·\n.+ ago\nHello from the channel\z/, rows[1].text)
    assert_no_selector ROWS, text: "Their question"

    # The channel message's row opens it in the channel
    rows[1].find("a").click
    assert_current_path "#{organization_organization_channel_path(@organization, @channel)}?message=#{sent.id}"
    assert_selector "[data-message-id='#{sent.id}']", text: "Hello from the channel"

    # Back returns to the Sent tab, and the reply's row opens its thread
    page.go_back
    assert_selector ROWS, count: 2
    find(ROWS, text: "My answer in the thread").find("a").click
    assert_current_path "#{organization_organization_channel_thread_path(@organization, @channel, @root)}?message=#{reply.id}"
    assert_selector "[data-message-id='#{reply.id}']", text: "My answer in the thread"
  end

  test "Load more brings the older ones" do
    35.times { |i| Message.create!(user: @user, channel: @channel, content: "<div>Sent #{i}</div>") }

    visit organization_organization_drafts_path(@organization, tab: "sent")

    assert_selector ROWS, count: 30
    assert_match(/Sent 34\z/, all(ROWS).first.text)
    assert_match(/Sent 5\z/, all(ROWS).last.text)
    click_button "Load more"
    assert_selector ROWS, count: 35
    assert_match(/Sent 0\z/, all(ROWS).last.text)
    assert_no_button "Load more"
  end

  [ 360, 390 ].each do |width|
    test "the Sent tab fits a #{width}px phone with 44px taps" do
      Message.create!(user: @user, channel: @channel,
        content: "<div>A long one that runs on well past the edge of a phone screen, and then some more and more</div>")
      Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>A reply</div>")
      emulate_phone(width)

      visit organization_organization_drafts_path(@organization, tab: "sent")
      wait_for_main_settled
      tabs = "[role='tab']"
      assert_selector tabs, count: 3
      assert_fits_and_taps(tabs, tabs, width: width)

      assert_selector ROWS, count: 2
      assert_selector ROWS, text: "in thread"
      assert_fits_and_taps(ROWS, "#{ROWS} a", width: width)

      find(ROWS, text: "A reply").find("a").click
      assert_current_path(%r{/channels/#{@channel.id}/threads/#{@root.id}\?message=\d+\z})
    end
  end

  private

  # The page slides in after a load; measure once it is in place
  def wait_for_main_settled
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("getComputedStyle(document.querySelector('main')).transform") == "none"
    end
  end

  def emulate_phone(width)
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: width, height: 740, deviceScaleFactor: 3, mobile: true)
  end

  # Everything in boxes lies inside the viewport's width, and each of taps,
  # scrolled into view, is at least 44x44 and fully on screen
  def assert_fits_and_taps(boxes, taps, width:)
    outside = evaluate_script(<<~JS)
      Array.from(document.querySelectorAll("#{boxes}"))
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.left < 0 || r.right > #{width})
        .map((r) => [r.left, r.right])
    JS
    assert_empty outside, "#{boxes} spill past #{width}px"
    small = evaluate_script(<<~JS)
      Array.from(document.querySelectorAll("#{taps}")).map((e) => {
        e.scrollIntoView({ block: "nearest" });
        const r = e.getBoundingClientRect();
        const onScreen = r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= #{width};
        return [e.textContent.trim(), r.width, r.height, onScreen];
      }).filter(([, w, h, onScreen]) => w < 44 || h < 44 || !onScreen)
    JS
    assert_empty small, "#{taps} under 44px or off screen"
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
