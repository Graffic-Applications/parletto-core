require "application_system_test_case"

# With a thread open, a reply another person sends from their own browser
# shows in the panel without a reload, and the parent's reply count in the
# channel follows it. The owner's threads were taller than the panel: the
# reply was added below the fold and looked as if it never came, so the
# panel opens on the newest reply and scrolls on to a live one (PCORE-591).
class ThreadReplyLiveTwoSessionsTest < ApplicationSystemTestCase
  REPLY_EDITOR = "trix-editor[aria-label='Reply in thread']".freeze
  IPHONE_WIDTH = 390
  EARLIER_REPLIES = 12
  NEW_REPLIES_PILL = "button[data-new-replies-pill]".freeze

  def setup
    @created_objects = []
    @user = create_user("thread-live-viewer@example.com", "Thread Viewer")
    @organization = create_organization("Thread Live Org")
    @replier = create_user("thread-live-replier@example.com", "Thread Replier")
    OrganizationMembership.create!(user: @replier, organization: @organization, role: "member")
    @channel = create_channel("thread-live-room")
    [ @user, @replier ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }

    @root = MessageCreationService.create(params: { content: "<div>Who has the release notes?</div>" },
      user: @user, channel: @channel, organization: @organization)
    # Long replies, as the Play Store reports were: together far taller than the panel
    EARLIER_REPLIES.times do |i|
      lines = Array.new(4) { |line| "Report #{i + 1} line #{line + 1}" }.join("<br>")
      ThreadReplyService.create(message: Message.new(content: "<div>#{lines}</div>"), user: @replier,
        channel: @channel, root_message: @root, organization: @organization)
    end
    ThreadParticipation.where(root_message: @root).update_all(unread_count: 0, last_read_at: Time.current)
  end

  def teardown
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  def reply_row
    find("[data-message-id='#{@root.id}'] button[data-thread-replies]")
  end

  def thread_panel
    find("[aria-label='Thread']")
  end

  def newest_earlier_reply
    @root.replies.order(:id).last
  end

  # The replier's own browser, with the thread open
  def open_replier_session
    return if @replier_signed_in

    using_session(:replier) do
      log_in_as(@replier)
      visit organization_organization_channel_thread_path(@organization, @channel, @root)
      assert_selector "#{REPLY_EDITOR}:focus"
    end
    @replier_signed_in = true
  end

  # The replier sends from the thread in their own browser
  def reply_from_other_browser(text)
    open_replier_session
    using_session(:replier) do
      find(REPLY_EDITOR).send_keys(text, :enter)
      within(thread_panel) { assert_selector "[data-message-id]", text: text }
    end
    @channel.messages.find_by!(plain_text: text)
  end

  # Where the message is against the thread's scrolling list: :in_view when
  # all of it is visible, :below or :above when it is cut off or out of view
  def thread_position(message)
    evaluate_script(<<~JS, message.id)
      (() => {
        const list = document.querySelector("[role='log'][aria-label='Thread']");
        const el = list && list.querySelector(`[data-message-id="${arguments[0]}"]`);
        if (!el) return "missing";
        const box = el.getBoundingClientRect(), view = list.getBoundingClientRect();
        if (box.bottom > view.bottom + 1) return "below";
        if (box.top < view.top - 1) return "above";
        return "in_view";
      })()
    JS
  end

  def assert_in_thread_view(message)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    position = thread_position(message)
    until position == "in_view" || Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.05
      position = thread_position(message)
    end
    assert_equal "in_view", position, "reply #{message.id} should be visible in the thread panel"
  end

  # The ids of the replies in the open panel, in the order shown (the root
  # is in its own section above them)
  def thread_reply_ids
    evaluate_script(<<~JS)
      Array.from(document.querySelectorAll("[role='log'][aria-label='Thread'] > [data-message-id]"))
        .map((el) => Number(el.dataset.messageId))
    JS
  end

  # The after_id read merged the new replies into the loaded ones: the
  # earlier replies are all still there, each reply once, in id order
  def assert_thread_replies(expected_ids)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    ids = thread_reply_ids
    until ids == expected_ids || Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.05
      ids = thread_reply_ids
    end
    assert_equal expected_ids, ids
  end

  def scroll_height_exceeds_panel?
    evaluate_script(<<~JS)
      (() => { const l = document.querySelector("[role='log'][aria-label='Thread']"); return l.scrollHeight > l.clientHeight + 200; })()
    JS
  end

  # Notes the pill if it shows at all, even for a moment
  def watch_for_pill
    execute_script(<<~JS)
      window.__newRepliesPillSeen = false;
      new MutationObserver(() => {
        if (document.querySelector("[data-new-replies-pill]")) window.__newRepliesPillSeen = true;
      }).observe(document.body, { childList: true, subtree: true });
    JS
  end

  def scroll_thread_to_top
    execute_script("document.querySelector(\"[role='log'][aria-label='Thread']\").scrollTop = 0")
  end

  def open_thread_from_channel
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    assert_selector "main", style: { transform: "none" }
    within(reply_row) { assert_text "#{EARLIER_REPLIES} replies" }
    reply_row.click
    within(thread_panel) { assert_selector "[data-message-id='#{newest_earlier_reply.id}']" }
    assert scroll_height_exceeds_panel?, "the thread should be taller than the panel"
  end

  test "a reply from another browser shows in view in the open thread, and the parent's count follows" do
    open_thread_from_channel
    # It opens on the newest reply
    assert_in_thread_view(newest_earlier_reply)
    earlier_ids = @root.replies.order(:id).ids
    assert_equal EARLIER_REPLIES, earlier_ids.size
    assert_thread_replies(earlier_ids)

    first = reply_from_other_browser("Here they are")
    within(thread_panel) { assert_selector "[data-message-id='#{first.id}']", text: "Here they are", count: 1 }
    assert_in_thread_view(first)
    assert_thread_replies(earlier_ids + [ first.id ])
    within(reply_row) { assert_text "#{EARLIER_REPLIES + 1} replies" }

    second = reply_from_other_browser("And the changelog")
    assert_in_thread_view(second)
    assert_thread_replies(earlier_ids + [ first.id, second.id ])
    within(reply_row) { assert_text "#{EARLIER_REPLIES + 2} replies" }
  end

  # The cable drops (the network went away, the laptop slept): a reply sent
  # meanwhile reached no one, so the panel reads the replies after its newest
  # one once it has subscribed again, and the next reply comes live as usual
  test "a reply sent while the cable is down shows after it reconnects, then the next one live" do
    open_thread_from_channel
    open_replier_session
    earlier_ids = @root.replies.order(:id).ids
    connects = evaluate_script("window.__cableConnects")

    ActionCable.server.connections.each { |connection| connection.close(reason: "test", reconnect: true) }
    missed = reply_from_other_browser("Sent while you were offline")
    # Not before the page has reconnected (ActionCable's monitor takes 6 s or more)
    assert_equal connects, evaluate_script("window.__cableConnects"), "the page reconnected before the reply"
    assert_no_selector "[data-message-id='#{missed.id}']"

    # Back in the foreground: it reconnects and subscribes again
    await_cable_connects(connects + 1, "reconnect") do
      execute_script("document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))")
    end
    assert_in_thread_view(missed)
    assert_thread_replies(earlier_ids + [ missed.id ])

    after = reply_from_other_browser("And this one live")
    assert_in_thread_view(after)
    assert_thread_replies(earlier_ids + [ missed.id, after.id ])
    within(reply_row) { assert_text "#{EARLIER_REPLIES + 2} replies" }
  end

  # A reader scrolled up to older replies stays where they are, with a "New
  # replies" pill above the composer that takes them to the newest (PCORE-593)
  test "a reader scrolled up to older replies stays where they are, and the pill takes them to the new reply" do
    open_thread_from_channel
    scroll_thread_to_top
    assert_no_selector NEW_REPLIES_PILL
    reply = reply_from_other_browser("Here they are")

    within(thread_panel) { assert_selector "[data-message-id='#{reply.id}']", text: "Here they are" }
    assert_selector NEW_REPLIES_PILL, text: "New replies ↓"
    assert_equal "below", thread_position(reply)
    assert_equal 0, evaluate_script("document.querySelector(\"[role='log'][aria-label='Thread']\").scrollTop")

    find(NEW_REPLIES_PILL).click
    assert_in_thread_view(reply)
    assert_no_selector NEW_REPLIES_PILL
  end

  test "the new replies pill goes once the reader scrolls down to the new reply" do
    open_thread_from_channel
    scroll_thread_to_top
    reply = reply_from_other_browser("Here they are")
    assert_selector NEW_REPLIES_PILL

    execute_script(<<~JS)
      const list = document.querySelector("[role='log'][aria-label='Thread']");
      list.scrollTop = list.scrollHeight;
    JS
    assert_no_selector NEW_REPLIES_PILL
    assert_in_thread_view(reply)
  end

  test "a reader at the newest reply never sees the new replies pill" do
    open_thread_from_channel
    watch_for_pill
    reply = reply_from_other_browser("Here they are")
    assert_in_thread_view(reply)
    assert_not evaluate_script("window.__newRepliesPillSeen"), "the pill showed at the newest reply"
  end

  test "a reader scrolled up gets no pill for their own reply" do
    open_thread_from_channel
    scroll_thread_to_top
    watch_for_pill
    find(REPLY_EDITOR).send_keys("My own answer", :enter)
    within(thread_panel) { assert_selector "[data-message-id]", text: "My own answer" }
    reply = @channel.messages.find_by!(plain_text: "My own answer")
    assert_in_thread_view(reply)
    assert_not evaluate_script("window.__newRepliesPillSeen"), "the pill showed for your own reply"
  end

  test "a reader scrolled up gets no pill for their own reply from another device" do
    open_thread_from_channel
    scroll_thread_to_top
    watch_for_pill
    using_session(:viewer_phone) do
      log_in_as(@user)
      visit organization_organization_channel_thread_path(@organization, @channel, @root)
      find("#{REPLY_EDITOR}:focus").send_keys("From my phone", :enter)
      within(thread_panel) { assert_selector "[data-message-id]", text: "From my phone" }
    end
    reply = @channel.messages.find_by!(plain_text: "From my phone")

    within(thread_panel) { assert_selector "[data-message-id='#{reply.id}']", text: "From my phone" }
    assert_equal "below", thread_position(reply)
    assert_not evaluate_script("window.__newRepliesPillSeen"), "the pill showed for your own reply"
  end

  test "a reply shows in view in a thread opened from the Threads page" do
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_threads_path(@organization) }
    assert_selector "main", style: { transform: "none" }
    find("[data-thread-row='#{@root.id}'] a").click
    within(thread_panel) { assert_selector "[data-message-id='#{newest_earlier_reply.id}']" }

    reply = reply_from_other_browser("Here they are")
    assert_in_thread_view(reply)
  end

  test "a reply shows in view in a thread opened from a link to its newest reply" do
    log_in_as(@user)
    await_cable_subscription do
      visit organization_organization_channel_thread_path(@organization, @channel, @root,
        message: newest_earlier_reply.id)
    end
    assert_selector "[data-message-id='#{newest_earlier_reply.id}'][data-link-highlight]"

    reply = reply_from_other_browser("Here they are")
    assert_in_thread_view(reply)
  end

  test "on a phone, a reply shows in view in the open thread" do
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
    open_thread_from_channel
    assert_in_thread_view(newest_earlier_reply)

    reply = reply_from_other_browser("Here they are")
    assert_in_thread_view(reply)
  end
end
