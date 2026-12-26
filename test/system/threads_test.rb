require "application_system_test_case"

# A thread the user started gets a reply from someone else while
# the Threads page is open; the row shows "1 new reply" and the sidebar entry
# counts 1 thread with new replies. Opening it lands on the reply in the
# thread panel and, back on the page, both are gone.
class ThreadsSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("threads-system@example.com", "Threads Starter")
    @organization = create_organization("Threads Org")
    @other = create_user("threads-replier@example.com", "Threads Replier")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("thread-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel).update!(last_read_at: Time.current)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)

    @root = MessageCreationService.create(params: { content: "<div>Who reviews the release?</div>" },
      user: @user, channel: @channel, organization: @organization)
    reply("I can, after lunch", user: @user)
    ThreadParticipation.find_by!(user: @user, root_message: @root).update!(unread_count: 0, last_read_at: Time.current)
    log_in_as(@user)
  end

  # The phone test's emulation outlives it in the shared browser
  def teardown
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  def reply(text, user: @other)
    message = Message.new(content: "<div>#{text}</div>")
    ThreadReplyService.create(message: message, user: user, channel: @channel, root_message: @root,
      organization: @organization)
    message
  end

  def reply_row
    find("[data-message-id='#{@root.id}'] button[data-thread-replies]")
  end

  def channel_link
    find("nav[aria-label='Channels and direct messages'] a[href='#{organization_organization_channel_path(@organization, @channel)}']")
  end

  # As in Slack: a reply only in the thread leaves the channel unread; the
  # parent says "2 replies · 1 new" and Threads is bold until the thread
  # is opened, however long the channel has been open
  test "a reply while away marks the parent and Threads, not the channel, until the thread is opened" do
    reply("Thanks, ping me when done")

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within(reply_row) do
      assert_text "2 replies"
      assert_selector "[data-thread-new]", text: "1 new"
      assert_text "Last reply"
    end
    within(channel_link) { assert_no_selector "span.sr-only", text: "unread", visible: :all }
    within(threads_link) { assert_selector "[data-sidebar-unread]", text: "Threads" }

    # Reading the channel leaves both
    page.refresh
    assert_selector "main", style: { transform: "none" }
    within(reply_row) { assert_selector "[data-thread-new]", text: "1 new" }
    within(threads_link) { assert_selector "[data-sidebar-unread]" }

    reply_row.click
    assert_selector "[data-message-id]", text: "Thanks, ping me when done"
    within(reply_row) do
      assert_text "2 replies"
      assert_no_selector "[data-thread-new]"
    end
    within(threads_link) { assert_no_selector "[data-sidebar-unread]" }
    assert_equal 0, ThreadParticipation.find_by!(user: @user, root_message: @root).unread_count
  end

  # As in Slack, the thread opens with "New replies" before the first reply
  # you had not seen, though opening it marks it read (PCORE-481)
  test "replies while away: the opened thread has a New replies divider before the first new one" do
    seen = reply("Sounds good")
    seen.update_columns(created_at: 2.minutes.ago)
    ThreadParticipation.find_by!(user: @user, root_message: @root).update!(unread_count: 0, last_read_at: 1.minute.ago)
    first_new = reply("Done, it is out")
    reply("Any issues?")

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within(reply_row) { assert_selector "[data-thread-new]", text: "2 new" }
    reply_row.click

    assert_selector "[role='separator'][aria-label='New replies'] + article[data-message-id='#{first_new.id}']"
    assert_selector "[role='separator'][aria-label='New replies']", count: 1
    within(reply_row) { assert_no_selector "[data-thread-new]" }
    assert_equal 0, ThreadParticipation.find_by!(user: @user, root_message: @root).unread_count
  end

  IPHONE_WIDTH = 390

  test "on an iPhone-width screen the parent's reply row is legible, 44px tall, and opens the thread" do
    reply("Thanks, ping me when done")
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)

    visit organization_organization_channel_path(@organization, @channel)
    # The channel slides in on a phone; measure once it is in place
    assert_selector "main", style: { transform: "none" }
    within(reply_row) { assert_selector "[data-thread-new]", text: "1 new" }
    width, height, right = page.evaluate_script(<<~JS, "[data-message-id='#{@root.id}'] button[data-thread-replies]")
      (() => { const r = document.querySelector(arguments[0]).getBoundingClientRect(); return [r.width, r.height, r.right]; })()
    JS
    assert_operator height, :>=, 44
    assert_operator right, :<=, IPHONE_WIDTH
    assert_operator width, :>, 0
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, IPHONE_WIDTH

    reply_row.click
    assert_selector "[data-message-id]", text: "Thanks, ping me when done"
    # The panel marks the thread read once it has loaded
    participation = ThreadParticipation.find_by!(user: @user, root_message: @root)
    deadline = Time.current + Capybara.default_max_wait_time
    sleep 0.1 while participation.reload.unread_count.positive? && Time.current < deadline
    assert_equal 0, participation.unread_count
  end

  def threads_link
    find("nav[aria-label='Channels and direct messages'] a[href='#{organization_organization_threads_path(@organization)}']")
  end

  def row
    find("[data-thread-row='#{@root.id}']")
  end

  test "a new reply shows live, and opening the thread clears it" do
    visit organization_organization_home_path(@organization)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    within(threads_link) { assert_no_selector "[data-threads-count]" }

    threads_link.click
    assert_current_path organization_organization_threads_path(@organization)
    within(row) do
      assert_text "#thread-room"
      assert_text "Who reviews the release?"
      assert_text "I can, after lunch"
      assert_no_text "new repl"
    end

    new_reply = reply("Thanks, ping me when done")

    within(row) do
      assert_text "1 new reply"
      assert_text "Thanks, ping me when done"
      assert_text "Threads Replier"
    end
    within(threads_link) do
      assert_selector "[data-threads-count]", text: "1"
      assert_selector "[data-sidebar-unread]"
    end

    row.find("a").click
    assert_current_path organization_organization_channel_thread_path(@organization, @channel, @root.id,
      message: new_reply.id)
    assert_selector "[data-message-id='#{new_reply.id}']", text: "Thanks, ping me when done"
    within(threads_link) { assert_no_selector "[data-threads-count]", visible: :all }
    assert_equal 0, ThreadParticipation.find_by!(user: @user, root_message: @root).unread_count

    threads_link.click
    within(row) do
      assert_text "Thanks, ping me when done"
      assert_no_text "new repl"
    end
  end

  # The owner never saw unread threads from elsewhere: the entry now counts
  # them live, from Home, and opening the thread clears the count (PCORE-494)
  test "a reply while Home is open counts 1 thread on the sidebar Threads entry until the thread is opened" do
    await_cable_subscription { visit organization_organization_home_path(@organization) }
    assert_selector "main", style: { transform: "none" }
    within(threads_link) do
      assert_no_selector "[data-threads-count]", visible: :all
      assert_no_selector "[data-sidebar-unread]"
    end

    new_reply = reply("Thanks, ping me when done")

    within(threads_link) do
      assert_selector "[data-threads-count]", text: "1"
      assert_selector "[data-threads-count] .sr-only", text: "thread with new replies", visible: :all
      assert_selector "[data-sidebar-unread]", text: "Threads"
    end

    visit organization_organization_channel_thread_path(@organization, @channel, @root.id, message: new_reply.id)
    assert_selector "[data-message-id='#{new_reply.id}']", text: "Thanks, ping me when done"
    within(threads_link) do
      assert_no_selector "[data-threads-count]", visible: :all
      assert_no_selector "[data-sidebar-unread]"
    end
    assert_equal 0, ThreadParticipation.find_by!(user: @user, root_message: @root).unread_count
  end

  # On a phone the org root is only the sidebar, the PWA's home screen; the
  # count must show and fit there
  test "on an iPhone-width home screen the Threads entry shows the count inside the screen" do
    reply("Thanks, ping me when done")
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)

    visit organization_path(@organization)
    count = threads_link.find("[data-threads-count]", text: "1")
    assert_operator page.evaluate_script("arguments[0].getBoundingClientRect().right", count), :<=, IPHONE_WIDTH
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, IPHONE_WIDTH
  end

  def phone_width
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
  end

  def thread_back_button
    find("button[aria-label='Back']")
  end

  # PCORE-502: back went to the channel whichever page the thread was opened from
  test "on a phone, back from a thread opened on the Threads page lands on the Threads page" do
    reply("Thanks, ping me when done")
    phone_width
    visit organization_organization_threads_path(@organization)
    assert_selector "main", style: { transform: "none" }

    row.click
    assert_selector "[data-message-id]", text: "Thanks, ping me when done"
    thread_back_button.click

    assert_current_path organization_organization_threads_path(@organization)
    assert_selector "[data-thread-row='#{@root.id}']"
    assert_no_selector "button[aria-label='Back']"

    # The browser's back gesture too, and the address stays on Threads
    row.click
    assert_selector "[data-message-id]", text: "Thanks, ping me when done"
    page.go_back
    assert_selector "[data-thread-row='#{@root.id}']"
    assert_current_path organization_organization_threads_path(@organization)
  end

  test "on a phone, back from a thread opened in its channel lands on the channel" do
    reply("Thanks, ping me when done")
    phone_width
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    reply_row.click
    assert_selector "[data-message-id]", text: "Thanks, ping me when done"
    thread_back_button.click

    assert_current_path organization_organization_channel_path(@organization, @channel)
    assert_no_selector "button[aria-label='Back']"
    assert_selector "[data-message-id='#{@root.id}']"
  end

  test "on a phone, back from a thread opened from its link lands on the channel" do
    phone_width
    visit organization_organization_channel_thread_path(@organization, @channel, root_id: @root.id)
    thread_back_button.click

    assert_current_path organization_organization_channel_path(@organization, @channel)
    assert_no_selector "button[aria-label='Back']"
  end

  # As in Slack's Threads view: "Reply…" under a row posts to the thread
  # without leaving the list. On a phone the tap brings the composer up
  # focused, ready to type (PCORE-749).
  test "on a phone, a reply from the Threads page shows in the row and in the thread" do
    reply("Thanks, ping me when done")
    phone_width
    visit organization_organization_threads_path(@organization)
    assert_selector "main", style: { transform: "none" }

    within(row) { find("button[data-thread-row-reply]", text: "Reply…").click }
    composer = within(row) { find("trix-editor[aria-label='Reply in thread']") }
    page.document.synchronize do
      raise Capybara::ExpectationNotMet, "row composer not focused" unless page.active_element == composer
    end
    assert_no_selector "input[data-thread-reply-focus]", visible: :all
    width, right = page.evaluate_script(<<~JS, composer)
      (() => { const r = arguments[0].getBoundingClientRect(); return [r.width, r.right]; })()
    JS
    assert_operator width, :>, 0
    assert_operator right, :<=, IPHONE_WIDTH
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, IPHONE_WIDTH

    page.send_keys("Done, it shipped")
    within(row) { find("button[aria-label='Send message']").click }

    # Still on Threads, the row now ends on the reply, the composer empty.
    # Replying read the thread: no "1 new reply" any more.
    assert_current_path organization_organization_threads_path(@organization)
    within(row) do
      assert_text "3 replies"
      assert_no_text "new reply"
      assert_no_selector "[data-thread-new-divider]"
      assert_selector ".border-l-2", text: "Done, it shipped"
      assert_selector "trix-editor[aria-label='Reply in thread']", exact_text: ""
    end
    sent = Message.where(thread_root: @root, user: @user).order(:id).last
    assert_equal "Done, it shipped", sent.plain_text.to_s.squish
    assert_not sent.also_in_channel
    assert_equal 0, ThreadParticipation.find_by!(user: @user, root_message: @root).unread_count

    within(row) { find("a").click }
    assert_selector "[data-message-id='#{sent.id}']", text: "Done, it shipped"
  end
end
