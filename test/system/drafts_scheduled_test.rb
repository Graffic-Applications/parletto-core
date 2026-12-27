require "application_system_test_case"

# The Drafts page's Scheduled tab (PCORE-810): every pending Send later
# message of the user's in the organization, soonest first, each opening its
# channel, with Edit, Send now and Cancel.
class DraftsScheduledSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  ROWS = "[aria-label='Scheduled messages'] li".freeze

  def setup
    @created_objects = []
    @user = create_user("drafts-scheduled@example.com", "Drafts Scheduled")
    @organization = create_organization("Drafts Scheduled Org")
    @first = create_channel("sched-first")
    @second = create_channel("sched-second")
    [ @first, @second ].each { |channel| ChannelMembership.find_or_create_by!(user: @user, channel: channel) }
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "messages scheduled in two channels are both listed, and Cancel removes one" do
    schedule_from_composer(@second, "Later in second", /\ATomorrow at/)
    schedule_from_composer(@first, "Soon in first", "In 1 hour")

    find("nav a[href='#{organization_organization_drafts_path(@organization)}']").click
    assert_selector "main", style: { transform: "none" }
    find("[role='tab']", text: "Scheduled").click

    assert_selector "[role='tab'][aria-selected='true']", text: "Scheduled"
    assert_selector ROWS, count: 2
    rows = all(ROWS)
    assert_match(/\A#sched-first\n·\nSends .+\nSoon in first/, rows[0].text)
    assert_match(/\A#sched-second\n·\nSends .+\nLater in second/, rows[1].text)

    within(rows[1]) { click_button "Cancel" }

    assert_selector ROWS, count: 1
    assert_selector ROWS, text: "Soon in first"
    assert_selector "[data-sonner-toast]", text: "Scheduled message cancelled"
    assert ScheduledMessage.find_by!(channel: @second).cancelled_at.present?
    assert ScheduledMessage.find_by!(channel: @first).pending?

    # A row opens its channel
    find(ROWS).find("a").click
    assert_current_path organization_organization_channel_path(@organization, @first)
    assert_button "1 scheduled message"
  end

  [ 360, 390 ].each do |width|
    test "the Scheduled tab fits a #{width}px phone with 44px taps, and Cancel removes one" do
      root = Message.create!(user: @user, channel: @first, content: "<div>Root</div>")
      ScheduledMessage.create!(user: @user, channel: @first, send_at: 2.hours.from_now,
                               content: "<div>First runs on well past the edge of a phone screen, and then some more and more</div>")
      ScheduledMessage.create!(user: @user, channel: @first, thread_root: root, send_at: 3.hours.from_now,
                               content: "<div>A reply in the thread</div>")
      ScheduledMessage.create!(user: @user, channel: @second, send_at: 4.hours.from_now,
                               content: "<div>Second channel</div>")
      emulate_phone(width)

      visit organization_organization_drafts_path(@organization)
      wait_for_main_settled
      tabs = "[role='tab']"
      assert_selector tabs, count: 2
      assert_fits_and_taps(tabs, tabs, width: width)
      find(tabs, text: "Scheduled").click

      assert_selector ROWS, count: 3
      assert_selector ROWS, text: "in thread"
      assert_fits_and_taps(ROWS, "#{ROWS} button", width: width)

      within(all(ROWS)[2]) { click_button "Cancel" }
      assert_selector ROWS, count: 2
      assert_no_selector ROWS, text: "Second channel"
      assert ScheduledMessage.find_by!(channel: @second).cancelled_at.present?

      # The thread reply's row opens its thread
      find(ROWS, text: "A reply in the thread").find("a").click
      assert_current_path organization_organization_channel_thread_path(@organization, @first, root)
    end
  end

  private

  def schedule_from_composer(channel, text, preset)
    visit organization_organization_channel_path(@organization, channel)
    assert_selector "main", style: { transform: "none" }
    composer = find(COMPOSER)
    composer.click
    composer.send_keys(text)
    click_button "Send later"
    find("[role='menuitem']", text: preset).click
    composer.send_keys(:enter)
    assert_selector "[data-sonner-toast]", text: "Scheduled for"
    assert_button "1 scheduled message"
  end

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
