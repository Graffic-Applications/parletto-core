require "application_system_test_case"

# Switching back to a channel opened earlier in the session puts you where
# you left it, as Slack (PCORE-923): the same older message in view, with
# "Jump to present ↓". Left at the bottom, it opens at the bottom; with new
# unread messages, at the unread line.
class ChannelViewMemorySystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @user = create_user("channel-view-memory@example.com", "View Memory Reader")
    @organization = create_organization("View Memory Org")
    @sender = create_user("channel-view-memory-sender@example.com", "View Memory Sender")
    OrganizationMembership.create!(user: @sender, organization: @organization, role: "member")
    @channel = create_channel("memory-room")
    @other = create_channel("other-room")
    [ @user, @sender ].each do |user|
      ChannelMembership.find_or_create_by!(user: user, channel: @channel)
      ChannelMembership.find_or_create_by!(user: user, channel: @other)
    end
    # Three pages of tall messages, each short enough not to fold (PCORE-915)
    @messages = Array.new(60) do |i|
      Message.create!(user: @sender, channel: @channel, created_at: 2.hours.ago + i.seconds,
                      content: "<div>Memory line #{i}<br>more<br>text<br>here</div>")
    end
    Message.create!(user: @sender, channel: @other, created_at: 2.hours.ago, content: "Other room hello")
    ChannelMembership.where(user: @user).update_all(unread_count: 0, last_read_at: 1.hour.ago)
    log_in_as(@user)
  end

  test "back to a channel left on an older page shows the same message and the pill" do
    target = @messages[15]
    open_channel_scrolled_to(target)

    sidebar_row(@other).click
    within("#messages") { assert_text "Other room hello" }
    sidebar_row(@channel).click

    assert_selector "#messages [data-message-id='#{target.id}']"
    assert_at_top_of_list(target)
    assert_selector "[data-jump-to-present-pill]"
    assert_no_selector "[data-unread-divider]"
    assert_no_selector "[data-link-highlight]"
  end

  test "back to a channel left at the bottom opens at the bottom" do
    visit organization_organization_channel_path(@organization, @channel)
    within("#messages") { assert_text "Memory line 59" }
    assert_at_bottom

    sidebar_row(@other).click
    within("#messages") { assert_text "Other room hello" }
    sidebar_row(@channel).click

    within("#messages") { assert_text "Memory line 59" }
    assert_at_bottom
    assert_no_selector "[data-jump-to-present-pill]"
  end

  test "a message posted while you were away opens at the unread line instead" do
    open_channel_scrolled_to(@messages[15])
    sidebar_row(@other).click
    within("#messages") { assert_text "Other room hello" }

    using_session(:sender) do
      log_in_as(@sender)
      visit organization_organization_channel_path(@organization, @channel)
      find(COMPOSER).send_keys("Posted while you were away", :enter)
      within("#messages") { assert_selector "[data-message-id]", text: "Posted while you were away" }
    end
    within(sidebar_row(@channel)) { assert_selector "[data-sidebar-unread]" }

    sidebar_row(@channel).click

    posted = @channel.messages.find_by!(plain_text: "Posted while you were away")
    within("#messages") do
      assert_selector "[data-unread-divider] + [data-message-id='#{posted.id}']"
    end
    assert_no_selector "#messages [data-message-id='#{@messages[15].id}']"
  end

  private

  def sidebar_row(channel)
    find("nav a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  # Opens the channel and scrolls up, loading older pages, until message is
  # at the top of the list
  def open_channel_scrolled_to(message)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    within("#messages") { assert_text "Memory line 59" }
    20.times do
      break if page.has_selector?("#messages [data-message-id='#{message.id}']", wait: 1)
      page.execute_script("document.getElementById('messages').scrollTop = 0")
    end
    page.execute_script(<<~JS, message.id)
      document.querySelector(`#messages [data-message-id="${arguments[0]}"]`).scrollIntoView({ block: "start" })
    JS
    assert_at_top_of_list(message)
    assert_selector "[data-jump-to-present-pill]"
  end

  def assert_at_top_of_list(message)
    assert_predicate_eventually("message #{message.id} at the top of the list") do
      page.evaluate_script(<<~JS, message.id)
        (() => {
          const list = document.getElementById("messages");
          const el = list && list.querySelector(`[data-message-id="${arguments[0]}"]`);
          if (!el) return false;
          return Math.abs(el.getBoundingClientRect().top - list.getBoundingClientRect().top) <= 2;
        })()
      JS
    end
  end

  def assert_at_bottom
    assert_predicate_eventually("the list to be at the bottom") do
      page.evaluate_script(<<~JS)
        (() => {
          const list = document.getElementById('messages');
          return list.scrollHeight - list.scrollTop - list.clientHeight <= 120;
        })()
      JS
    end
  end

  def assert_predicate_eventually(what)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    loop do
      return if yield
      flunk "expected #{what}" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.1
    end
  end
end
