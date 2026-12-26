require "application_system_test_case"

# On a computer the header shows a channel's name in full when there is room,
# with or without a topic. In a narrow column (next to the thread panel) a
# long name truncates, and the topic gives up its width first, while the
# Messages / Canvas tabs keep theirs. PCORE-735: a
# negative margin on the name button cut "design" to "des…" at 1400px.
class ChannelHeaderNameTest < ApplicationSystemTestCase
  NAME = "[data-channel-details] span.truncate".freeze

  def setup
    @created_objects = []
    @user = create_user("header-name@example.com", "Header Name")
    @organization = create_organization("Header Name Org")
    log_in_as(@user)
  end

  test "a short name shows in full with room to spare, with and without a topic" do
    page.current_window.resize_to(1400, 1000)
    plain = joined_channel("design")
    with_topic = joined_channel("ops", description: "Weekly releases and on-call")

    visit organization_organization_channel_path(@organization, plain)
    assert_selector NAME, text: "design"
    assert_selector "[data-testid=channel-topic]", text: "Set a topic"
    assert_not_truncated

    visit organization_organization_channel_path(@organization, with_topic)
    assert_selector NAME, text: "ops"
    assert_selector "[data-testid=channel-topic]", text: "Weekly releases and on-call"
    assert_not_truncated
  end

  test "a long name truncates next to the thread panel, the topic first" do
    page.current_window.resize_to(1000, 1000)
    channel = joined_channel("quarterly-planning-and-roadmap-discussion",
      description: "Where the roadmap for the next two quarters gets argued out")
    root = Message.create!(user: @user, channel: channel, content: "<div>Thread root text</div>")
    Message.create!(user: @user, channel: channel, thread_root: root, content: "<div>Thread reply text</div>")

    visit organization_organization_channel_thread_path(@organization, channel, root)
    assert_text "Thread reply text"
    assert_selector NAME, text: "quarterly-planning"

    page.document.synchronize do
      sizes = widths
      raise Capybara::ExpectationNotMet, "name not truncated: #{sizes}" unless sizes["name"] < sizes["nameFull"]
      # The topic shrinks 100 times faster, so it ends up the narrower of the two
      raise Capybara::ExpectationNotMet, "topic kept its width: #{sizes}" unless sizes["topic"] < sizes["name"]
    end
    # The tabs at the right of the row go down to their icons and stay whole,
    # left of the thread panel, with the name still showing
    canvas = find("[role='tablist'][aria-label='Channel views'] [role='tab'][title='Canvas']")
    assert_equal "Canvas", canvas.text(:all).strip
    page.document.synchronize do
      tab = canvas.rect
      column = find("#channel-column").rect
      raise Capybara::ExpectationNotMet, "tabs past the column: #{tab.to_h} #{column.to_h}" if tab.x + tab.width > column.x + column.width
      raise Capybara::ExpectationNotMet, "name squeezed out: #{widths}" if widths["name"] < 40
    end
  ensure
    page.current_window.resize_to(1400, 1400)
  end

  private

  def joined_channel(name, description: nil)
    channel = create_channel(name)
    channel.update!(description: description) if description
    ChannelMembership.create!(user: @user, channel: channel)
    channel
  end

  # Retried: the desktop column slides in on load
  def assert_not_truncated
    page.document.synchronize do
      sizes = widths
      raise Capybara::ExpectationNotMet, "name truncated: #{sizes}" if sizes["name"] < sizes["nameFull"]
    end
  end

  def widths
    page.evaluate_script(<<~JS)
      (function() {
        const name = document.querySelector("#{NAME}");
        const topic = document.querySelector("[data-testid=channel-topic]");
        return { name: name.clientWidth, nameFull: name.scrollWidth, topic: topic && topic.clientWidth };
      })()
    JS
  end
end
