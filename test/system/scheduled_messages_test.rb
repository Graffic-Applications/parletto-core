require "application_system_test_case"

# "Send later" from the composer sets a send time, and the next send
# schedules the message instead of posting it; the "1 scheduled message"
# notice above the composer opens the list, and cancelling it there means it
# never posts.
class ScheduledMessagesSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("scheduled-system@example.com", "Scheduled System")
    @organization = create_organization("Scheduled Org")
    @channel = create_channel("scheduled-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "schedules a message from the composer, sees the notice, and cancels it" do
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    composer = find(COMPOSER)
    composer.click
    composer.send_keys("Release notes are up")
    click_button "Send later"
    find("[role='menuitem']", text: "In 1 hour").click

    # Picking a time only sets it; the text stays and more can be typed
    assert_button text: /\AScheduled for (today|tomorrow) at/
    assert_selector COMPOSER, text: "Release notes are up"
    assert_equal 0, ScheduledMessage.count
    composer.send_keys(" today")
    composer.send_keys(:enter)

    assert_selector "[data-sonner-toast]", text: "Scheduled for"
    assert_selector COMPOSER, exact_text: ""
    assert_no_button text: /\AScheduled for/
    scheduled = ScheduledMessage.sole
    assert_equal [ @user, @channel ], [ scheduled.user, scheduled.channel ]
    assert_includes scheduled.content, "Release notes are up today"
    assert_in_delta 1.hour.from_now, scheduled.send_at, 1.minute
    assert_no_selector "#messages", text: "Release notes are up"

    click_button "1 scheduled message"
    within("[role='dialog']") do
      within("[aria-label='Scheduled messages']") do
        assert_selector "li", text: "Release notes are up"
        click_button "Cancel message"
      end
      assert_text "No scheduled messages."
    end

    assert scheduled.reload.cancelled_at.present?
    find("[role='dialog'] button", text: "Close").click
    assert_no_button "1 scheduled message"

    # Its time comes and goes without a post
    travel 61.minutes do
      SendScheduledMessagesJob.perform_now(scheduled)
    end
    assert_equal 0, @channel.messages.count
  end

  # The edit form waits for Trix to sync its hidden input before reading it
  test "Save right after typing in the scheduled edit form keeps the last keystrokes" do
    scheduled = ScheduledMessage.create!(user: @user, channel: @channel,
                                         content: "<div>Standup notes</div>", send_at: 2.hours.from_now)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    click_button "1 scheduled message"
    within("[role='dialog']") do
      click_button "Edit"
      # Focused by itself with the caret after the text
      editor = find("trix-editor[aria-label='Edit scheduled message']:focus", text: "Standup notes")
      type_and_click_at_once(editor, " v2", find_button("Save"))
      assert_selector "li", text: "Standup notes v2"
    end
    assert_includes scheduled.reload.content.to_s, "Standup notes v2"
  end

  # On a phone the send button turns into Schedule while a time is set, and
  # the "Scheduled for" toast shows at the top, clear of the composer, and
  # goes on one tap
  test "on a phone the send button schedules and the toast stays off the composer" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)

    composer = find(COMPOSER)
    composer.click
    composer.send_keys("From the phone")
    find("form button[aria-label='Send later']").click
    find("[role='menuitem']", text: "In 1 hour").click

    find("form button[data-trix-send-button][aria-label='Schedule']").click

    toast = find("[data-sonner-toast]", text: "Scheduled for")
    assert_selector "form button[data-trix-send-button][aria-label='Send message']"
    assert_includes ScheduledMessage.sole.content, "From the phone"
    toast_bottom, composer_top = page.evaluate_script(<<~JS)
      [document.querySelector("[data-sonner-toast]").getBoundingClientRect().bottom,
       document.querySelector("form:has(trix-editor)").getBoundingClientRect().top]
    JS
    assert_operator toast_bottom, :<, composer_top

    toast.find("[data-close-button]").click
    assert_no_selector "[data-sonner-toast]"
    assert_equal 0, @channel.messages.count
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
