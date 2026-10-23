require "application_system_test_case"

# PCORE-130: scrolling to the top of a channel loads the previous page of
# history and keeps the messages that were in view in place.
class MessageHistoryPagingSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("history-paging-system@example.com", "History Paging System")
    @organization = create_organization("History Paging Org")
    @channel = create_channel("history-paging-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    # Tall messages, so that one page is more than a screen and the top
    # sentinel is out of view until the list is scrolled up
    @messages = Array.new(65) do |i|
      Message.create!(user: @user, channel: @channel,
                      content: "<div>History line #{i}<br>more<br>text<br>here</div>")
    end
    log_in_as(@user)
  end

  test "scrolling up loads older pages and keeps the scroll position" do
    visit organization_organization_channel_path(@organization, @channel)

    within("#messages") do
      assert_text "History line 64"
      assert_no_text "History line 44"
    end

    scroll_to_top_until("History line 44")
    assert_operator messages_scroll_top, :>, 0, "older messages should be prepended above the view"
    within("#messages") do
      assert_selector "[data-message-id='#{@messages[45].id}']"
      assert_no_text "History line 24"
    end

    scroll_to_top_until("History line 24")
    scroll_to_top_until("History line 0")

    within("#messages") do
      assert_text "History line 0"
      assert_text "History line 64"
      assert_no_text "Loading older messages..."
    end
    assert_no_selector "[data-testid='older-messages-sentinel']"
  end

  test "scrolling up after opening a message link loads older messages" do
    linked = @messages[40]

    visit organization_organization_channel_path(@organization, @channel, message: linked.id)

    within("#messages") do
      assert_selector "[data-message-id='#{linked.id}'][data-link-highlight]"
      assert_no_text "History line 25"
    end

    scroll_to_top_until("History line 25")
    scroll_to_top_until("History line 0")

    within("#messages") do
      assert_text "History line 40"
      assert_no_text "History line 64"
    end
    assert_button "Jump to latest messages"
  end

  private

  def messages_scroll_top
    page.evaluate_script("document.getElementById('messages').scrollTop")
  end

  # Scroll the message list to the top until the text has loaded. Each
  # scroll reaches the sentinel; the page it loads keeps the view in place,
  # so scrolling again is needed for the page after.
  def scroll_to_top_until(text)
    10.times do
      page.execute_script("document.getElementById('messages').scrollTop = 0")
      return if page.has_text?(text, wait: 2)
    end
    flunk "#{text.inspect} never loaded while scrolling up"
  end
end
