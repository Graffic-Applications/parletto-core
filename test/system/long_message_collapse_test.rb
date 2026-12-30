require "application_system_test_case"

# A very long message folds to its first lines with a fade and "Show more",
# as in Slack; a click shows all of it and "Show less" folds it back
# (PCORE-915). A short message has neither.
class LongMessageCollapseTest < ApplicationSystemTestCase
  TOGGLE = "button[data-long-text-toggle]".freeze

  def setup
    @created_objects = []
    @user = create_user("long-message@example.com", "Long Message")
    @organization = create_organization("Long Message Org")
    @channel = create_channel("long-message-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @long = Message.create!(user: @user, channel: @channel, content: lines(60, "Long"))
    @short = Message.create!(user: @user, channel: @channel, content: lines(3, "Short"))
  end

  test "on a computer a 60-line message shows Show more, and Show less folds it again" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    assert_toggles(find("#messages [data-message-id='#{@long.id}']"))
    assert_no_selector "#messages [data-message-id='#{@short.id}'] #{TOGGLE}"
  end

  test "on a 390 px phone a tap on Show more shows the whole message" do
    page.current_window.resize_to(390, 844)
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)

    assert_toggles(find("#messages [data-message-id='#{@long.id}']"))
    assert_no_selector "#messages [data-message-id='#{@short.id}'] #{TOGGLE}"
  end

  test "a long reply in the thread panel folds the same way" do
    reply = Message.new(content: lines(60, "Reply"))
    ThreadReplyService.create(message: reply, user: @user, channel: @channel, root_message: @short,
      organization: @organization)
    log_in_as(@user)
    visit organization_organization_channel_thread_path(@organization, @channel, @short.id)

    thread = find("[role='log'][aria-label='Thread']")
    assert_toggles(thread.find("[data-message-id='#{reply.id}']"))
    thread.assert_no_selector "[data-message-id='#{@short.id}'] #{TOGGLE}"
  end

  test "a message link opens on its message in full" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel, message: @long.id)

    message = find("#messages [data-message-id='#{@long.id}']")
    message.assert_selector TOGGLE, text: "Show less"
    message.assert_selector "[data-long-text='expanded']"
  end

  private

  def lines(count, word)
    (1..count).map { |i| "<div>#{word} line #{i}</div>" }.join
  end

  # Folded, the text stops at about 12 lines (18rem) and the last line is
  # under the clamp; open, it is all there
  def assert_toggles(message)
    content = message.find("[data-long-text='collapsed']")
    toggle = message.find(TOGGLE, text: "Show more")
    assert_operator content.evaluate_script("this.getBoundingClientRect().height"), :<=, 18 * 16 + 1
    assert_not last_line_visible?(content)
    save_screenshot_if_requested("long-message-collapsed")

    toggle.click
    message.assert_selector "[data-long-text='expanded']"
    message.assert_selector TOGGLE, text: "Show less"
    assert last_line_visible?(content)
    save_screenshot_if_requested("long-message-expanded")

    message.find(TOGGLE, text: "Show less").click
    message.assert_selector "[data-long-text='collapsed']"
    message.assert_selector TOGGLE, text: "Show more"
  end

  # Whether the content's last line is inside its box (not clipped)
  def last_line_visible?(content)
    content.evaluate_script(<<~JS)
      (() => {
        const box = this.getBoundingClientRect();
        const divs = this.querySelectorAll("div");
        const last = divs[divs.length - 1];
        return last.getBoundingClientRect().bottom <= box.bottom + 1;
      })()
    JS
  end

  # SCREENSHOT_DIR=tmp/shots saves the images for the PR
  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
