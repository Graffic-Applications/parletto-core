require "application_system_test_case"

# A message another person sends from their own browser shows in the open
# channel without a reload. At the newest message the list follows it; a
# reader scrolled up to older messages stays where they are, with a "New
# messages" pill above the composer that takes them to the newest (PCORE-646).
class ChannelMessageLiveTwoSessionsTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  IPHONE_WIDTH = 390
  EARLIER_MESSAGES = 12
  NEW_MESSAGES_PILL = "button[data-new-messages-pill]".freeze

  def setup
    @created_objects = []
    @user = create_user("channel-live-reader@example.com", "Channel Reader")
    @organization = create_organization("Channel Live Org")
    @sender = create_user("channel-live-sender@example.com", "Channel Sender")
    OrganizationMembership.create!(user: @sender, organization: @organization, role: "member")
    @channel = create_channel("channel-live-room")
    [ @user, @sender ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }

    # Long messages: together far taller than the list
    EARLIER_MESSAGES.times do |i|
      lines = Array.new(4) { |line| "Update #{i + 1} line #{line + 1}" }.join("<br>")
      MessageCreationService.create(params: { content: "<div>#{lines}</div>" }, user: @sender,
        channel: @channel, organization: @organization)
    end
    # All read, so the channel opens at the newest message, not on a divider
    ChannelMembership.where(channel: @channel).update_all(unread_count: 0, last_read_at: Time.current)
  end

  def teardown
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  def newest_earlier_message
    @channel.messages.order(:id).last
  end

  # The sender's own browser, with the channel open
  def open_sender_session
    return if @sender_signed_in

    using_session(:sender) do
      log_in_as(@sender)
      visit organization_organization_channel_path(@organization, @channel)
      assert_selector "#{COMPOSER}:focus"
    end
    @sender_signed_in = true
  end

  # The sender sends from the channel in their own browser
  def send_from_other_browser(text)
    open_sender_session
    using_session(:sender) do
      find(COMPOSER).send_keys(text, :enter)
      within("#messages") { assert_selector "[data-message-id]", text: text }
    end
    @channel.messages.find_by!(plain_text: text)
  end

  # Where the message is against the list: :in_view when all of it is
  # visible, :below or :above when it is cut off or out of view
  def list_position(message)
    evaluate_script(<<~JS, message.id)
      (() => {
        const list = document.getElementById("messages");
        const el = list && list.querySelector(`[data-message-id="${arguments[0]}"]`);
        if (!el) return "missing";
        const box = el.getBoundingClientRect(), view = list.getBoundingClientRect();
        if (box.bottom > view.bottom + 1) return "below";
        if (box.top < view.top - 1) return "above";
        return "in_view";
      })()
    JS
  end

  def assert_in_list_view(message)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    position = list_position(message)
    until position == "in_view" || Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.05
      position = list_position(message)
    end
    assert_equal "in_view", position, "message #{message.id} should be visible in the list"
  end

  # Notes the pill if it shows at all, even for a moment
  def watch_for_pill
    execute_script(<<~JS)
      window.__newMessagesPillSeen = false;
      new MutationObserver(() => {
        if (document.querySelector("[data-new-messages-pill]")) window.__newMessagesPillSeen = true;
      }).observe(document.body, { childList: true, subtree: true });
    JS
  end

  # The list scrolls to the bottom again 100 ms after it opens (scrollDelayed),
  # so scroll up until it stays there
  def scroll_list_to_top
    evaluate_async_script(<<~JS)
      const done = arguments[0];
      const list = document.getElementById("messages");
      const up = () => {
        list.scrollTop = 0;
        setTimeout(() => (list.scrollTop === 0 ? done() : up()), 400);
      };
      up();
    JS
  end

  def list_scroll_top
    evaluate_script("document.getElementById('messages').scrollTop")
  end

  def open_channel
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    assert_selector "main", style: { transform: "none" }
    within("#messages") { assert_selector "[data-message-id='#{newest_earlier_message.id}']" }
    assert_in_list_view(newest_earlier_message)
    assert evaluate_script(<<~JS), "the history should be taller than the list"
      (() => { const l = document.getElementById("messages"); return l.scrollHeight > l.clientHeight + 200; })()
    JS
  end

  test "a reader at the newest message sees a message from another browser in view, with no pill" do
    open_channel
    watch_for_pill
    message = send_from_other_browser("Deploy is done")
    within("#messages") { assert_selector "[data-message-id='#{message.id}']", text: "Deploy is done", count: 1 }
    assert_in_list_view(message)
    assert_not evaluate_script("window.__newMessagesPillSeen"), "the pill showed at the newest message"
  end

  test "a reader scrolled up stays where they are, and the pill takes them to the new message" do
    open_channel
    scroll_list_to_top
    assert_no_selector NEW_MESSAGES_PILL
    message = send_from_other_browser("Deploy is done")

    within("#messages") { assert_selector "[data-message-id='#{message.id}']", text: "Deploy is done" }
    assert_selector NEW_MESSAGES_PILL, text: "New messages ↓"
    assert_equal "below", list_position(message)
    assert_equal 0, list_scroll_top

    find(NEW_MESSAGES_PILL).click
    assert_in_list_view(message)
    assert_no_selector NEW_MESSAGES_PILL
    # The open channel stays read
    assert_equal 0, ChannelMembership.find_by!(user: @user, channel: @channel).unread_count
  end

  test "the new messages pill goes once the reader scrolls down to the new message" do
    open_channel
    scroll_list_to_top
    message = send_from_other_browser("Deploy is done")
    assert_selector NEW_MESSAGES_PILL

    execute_script("const l = document.getElementById('messages'); l.scrollTop = l.scrollHeight;")
    assert_no_selector NEW_MESSAGES_PILL
    assert_in_list_view(message)
  end

  test "a reader scrolled up gets no pill for their own message, and is taken to it" do
    open_channel
    scroll_list_to_top
    watch_for_pill
    find(COMPOSER).send_keys("My own update", :enter)
    within("#messages") { assert_selector "[data-message-id]", text: "My own update" }
    message = @channel.messages.find_by!(plain_text: "My own update")
    assert_in_list_view(message)
    assert_not evaluate_script("window.__newMessagesPillSeen"), "the pill showed for your own message"
  end

  test "on a phone, the pill shows above the composer and takes the reader to the new message" do
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
    open_channel
    scroll_list_to_top
    message = send_from_other_browser("Deploy is done")

    pill = find(NEW_MESSAGES_PILL, text: "New messages ↓")
    pill_bottom, composer_top, pill_left, pill_right = evaluate_script(<<~JS, pill, find(COMPOSER))
      (() => {
        const pill = arguments[0].getBoundingClientRect();
        const composer = arguments[1].closest("form").getBoundingClientRect();
        return [pill.bottom, composer.top, pill.left, pill.right];
      })()
    JS
    assert_operator pill_bottom, :<=, composer_top, "the pill should sit above the composer"
    assert_operator pill_left, :>=, 0
    assert_operator pill_right, :<=, IPHONE_WIDTH
    assert_equal 0, list_scroll_top

    pill.click
    assert_in_list_view(message)
    assert_no_selector NEW_MESSAGES_PILL
  end
end
