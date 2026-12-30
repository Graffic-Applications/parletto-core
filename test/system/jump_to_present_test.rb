require "application_system_test_case"

# "Jump to present ↓" (PCORE-914): away from the newest messages, after a
# message link or a long scroll up, a pill at the bottom of the list takes
# you back to them. A channel opened as usual shows none.
class JumpToPresentSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("jump-to-present-system@example.com", "Jump To Present System")
    @organization = create_organization("Jump To Present Org")
    @channel = create_channel("jump-to-present-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    # Tall messages, more than two pages of them, so that a page is several
    # screens
    @messages = Array.new(120) do |i|
      Message.create!(user: @user, channel: @channel,
                      content: "<div>Present line #{i}<br>more<br>text<br>here</div>")
    end
    log_in_as(@user)
  end

  test "a message link shows the pill, which loads the newest messages and goes" do
    linked = @messages[10]

    visit organization_organization_channel_path(@organization, @channel, message: linked.id)

    within("#messages") do
      assert_selector "[data-message-id='#{linked.id}'][data-link-highlight]"
      assert_no_text "Present line 119"
    end

    click_on "Jump to present"

    within("#messages") { assert_text "Present line 119" }
    assert_no_selector "[data-jump-to-present-pill]"
    assert_at_bottom
  end

  test "a channel opens without the pill, and it shows more than two screens up" do
    visit organization_organization_channel_path(@organization, @channel)

    within("#messages") { assert_text "Present line 119" }
    assert_at_bottom
    assert_no_selector "[data-jump-to-present-pill]"

    # Older pages load as you go up, and the pill shows once you are more
    # than two screens above the newest message
    scroll_up_until_pill
    find("[data-jump-to-present-pill]").click

    assert_no_selector "[data-jump-to-present-pill]"
    assert_at_bottom
  end

  test "on a phone the pill takes you back too" do
    page.current_window.resize_to(390, 844)
    linked = @messages[10]

    visit organization_organization_channel_path(@organization, @channel, message: linked.id)

    assert_selector "[data-message-id='#{linked.id}'][data-link-highlight]"
    click_on "Jump to present"

    within("#messages") { assert_text "Present line 119" }
    assert_no_selector "[data-jump-to-present-pill]"
    assert_at_bottom
  end

  private

  def scroll_up_until_pill
    10.times do
      page.execute_script("document.getElementById('messages').scrollTop = 0")
      return if page.has_selector?("[data-jump-to-present-pill]", wait: 2)
    end
    flunk "the pill never showed while scrolling up"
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
