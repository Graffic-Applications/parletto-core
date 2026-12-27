require "application_system_test_case"

# "Send later" in a thread's composer (PCORE-804): the reply is scheduled in
# the thread, with its "Also send to #channel", the thread shows its own
# "1 scheduled message" notice (the channel's composer doesn't count it), and
# at its time it posts in the thread like a reply sent then.
class ScheduledThreadRepliesSystemTest < ApplicationSystemTestCase
  REPLY_EDITOR = "trix-editor[aria-label='Reply in thread']".freeze
  REPLY_FORM = "form:has(#{REPLY_EDITOR})".freeze
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("scheduled-thread-system@example.com", "Scheduled Thread")
    @other = create_user("scheduled-thread-other@example.com", "Thread Other")
    @organization = create_organization("Scheduled Thread Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("scheduled-thread-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @root = Message.create!(user: @other, channel: @channel, content: "<div>Who has the keys?</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "schedules a thread reply, sees the thread's notice, and it posts in the thread" do
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_selector "#{REPLY_EDITOR}:focus"

    check "Also send to #scheduled-thread-room"
    find(REPLY_FORM).find("button[aria-label='Send later']").click
    find("[role='menuitem']", text: "In 1 hour").click
    within(thread_composer) { assert_button text: /\AScheduled for (today|tomorrow) at/ }
    find(REPLY_EDITOR).send_keys("I do", :enter)

    assert_selector "[data-sonner-toast]", text: "Scheduled for"
    assert_selector REPLY_EDITOR, exact_text: ""
    assert_no_checked_field "Also send to #scheduled-thread-room"
    scheduled = ScheduledMessage.sole
    assert_equal [ @root, true ], [ scheduled.thread_root, scheduled.also_in_channel ]
    assert_includes scheduled.content, "I do"
    assert_equal 0, @root.replies.count

    # The thread's notice lists it; the channel's composer has none
    within(thread_composer) { assert_button "1 scheduled message" }
    assert_selector "button", text: "scheduled message", count: 1

    travel 61.minutes do
      SendScheduledMessagesJob.perform_now(scheduled)
    end
    reply = scheduled.reload.message
    assert_equal [ @root, true ], [ reply.thread_root, reply.also_in_channel ]

    # It arrives live in the thread and, sent to the channel, its timeline
    assert_selector "[data-message-id='#{reply.id}']", text: "I do"
    within("#messages") do
      assert_text "I do"
      assert_link "replied to a thread"
    end
  end

  test "on a phone the thread's Send later menu has 44px taps and the send button schedules" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_thread_path(@organization, @channel, @root)

    find(REPLY_EDITOR).click
    find(REPLY_EDITOR).send_keys("From the phone")
    find(REPLY_FORM).find("button[aria-label='Send later']").click
    heights = page.evaluate_script(<<~JS)
      Array.from(document.querySelectorAll("[role='menu'] [role='menuitem']"))
        .map((item) => item.getBoundingClientRect().height)
    JS
    assert heights.any?
    assert heights.all? { |height| height >= 44 }, "menu items are #{heights}"
    find("[role='menuitem']", text: "In 1 hour").click

    find(REPLY_FORM).find("button[data-trix-send-button][aria-label='Schedule']").click

    assert_selector "[data-sonner-toast]", text: "Scheduled for"
    assert_selector "#{REPLY_FORM} button[data-trix-send-button][aria-label='Send message']"
    assert_equal @root, ScheduledMessage.sole.thread_root
    assert_equal 0, @root.replies.count
  end

  private

  # The thread's composer with its notices above the form
  def thread_composer
    find(REPLY_FORM).find(:xpath, "..")
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
