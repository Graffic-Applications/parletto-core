require "application_system_test_case"

# PCORE-136: with a thread open, the channel column shrinks next to the thread
# panel, so the header's Pinned button and channel menu stay clickable.
class ThreadPanelLayoutSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("thread-layout-system@example.com", "Thread Layout System")
    @organization = create_organization("Thread Layout Org")
    @channel = create_channel("thread-layout-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Thread root text</div>")
    Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>Thread reply text</div>")
    Pin.create!(message: @root, channel: @channel, pinned_by: @user)
    log_in_as(@user)
  end

  test "the Pinned button and channel menu stay clickable with a thread open" do
    open_thread
    assert_header_controls_clickable
  end

  test "the header controls stay clickable next to the thread panel at tablet width" do
    page.current_window.resize_to(800, 1000)
    open_thread
    assert_header_controls_clickable
  ensure
    page.current_window.resize_to(1400, 1400)
  end

  private

  # The page loads in steps: the channel with its header ("Loading
  # channel..."), then its messages ("Loading messages...") and the thread side
  # by side. Under load the whole chain can take longer than one wait, so wait
  # for each step in turn (PCORE-212).
  def open_thread
    visit organization_organization_channel_thread_path(@organization, @channel, @root)
    assert_selector "button[aria-label='Channel actions']"
    assert_selector "#messages[role='log']", text: "Thread root text"
    assert_text "Thread reply text"
  end

  def assert_header_controls_clickable
    assert_topmost "button[aria-label^='Pinned messages']"
    assert_topmost "button[aria-label='Channel actions']"

    find("button[aria-label='Channel actions']").click
    assert_button "Members"
    send_keys :escape

    find("button[aria-label='Pinned messages (1)']").click
    within("[aria-label='Pinned messages']") { assert_text "Thread root text" }
  end

  # The control is what a click at its centre lands on, not the thread panel.
  # Retried like other Capybara assertions: the column's margin animates in.
  def assert_topmost(selector)
    page.document.synchronize do
      raise Capybara::ExpectationNotMet, "#{selector} is covered by another element" unless topmost?(selector)
    end
  end

  def topmost?(selector)
    page.evaluate_script(<<~JS, selector)
      (function(selector) {
        const el = document.querySelector(selector);
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return el.contains(hit);
      })(arguments[0])
    JS
  end
end
