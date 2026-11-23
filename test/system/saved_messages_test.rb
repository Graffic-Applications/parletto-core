require "application_system_test_case"

# Save a message from its menu, find it under Saved in the sidebar,
# open it from there, and unsave it.
class SavedMessagesSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("saved-system@example.com", "Saved System")
    @organization = create_organization("Saved Org")
    @channel = create_channel("saved-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @messages = Array.new(60) do |i|
      Message.create!(user: @user, channel: @channel, content: "<div>History line #{i}</div>")
    end
    log_in_as(@user)
  end

  test "saves a message from its menu, opens it from Saved, and unsaves it" do
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    latest = find("#messages [data-message-id='#{@messages.last.id}']")
    choose_message_action(latest, "Save message")

    within(latest) { assert_selector "[data-testid='saved-marker']" }
    assert SavedMessage.exists?(user: @user, message: @messages.last)
    saved_link = find("nav a[href='#{organization_organization_saved_messages_path(@organization)}']")
    within(saved_link) { assert_selector "span.sr-only", text: "saved message", visible: :all }
    assert_match(/\ASaved\s*1/, saved_link.text)

    saved_link.click
    within("[aria-label='Saved messages']") do
      entry = find("li", text: "History line 59")
      assert_match(/in\s+#saved-room/, entry.text)
      entry.find("a").click
    end

    assert_selector "#messages [data-message-id='#{@messages.last.id}'][data-link-highlight]", text: "History line 59"
    assert_current_path organization_organization_channel_path(@organization, @channel, message: @messages.last.id)
    # The link loads only the ten messages before this one. Whether they fill
    # the list depends on row and window height, and only if they don't does
    # the list load the page before them (lines 29-48) by itself. Scroll to
    # the top so it always does, once the list has placed the linked message
    # and shows the sentinel. Until that page lands, the sentinel and
    # "Loading older messages..." push the message down by more than half its
    # height, and a hover aimed at it ends up on the message above, whose menu
    # then shows instead
    assert_selector "#messages [data-testid='older-messages-sentinel']"
    execute_script("document.getElementById('messages').scrollTop = 0")
    assert_selector "#messages [data-message-id='#{@messages[29].id}']", text: "History line 29"
    assert_no_text "Loading older messages..."

    latest = find("#messages [data-message-id='#{@messages.last.id}']")
    choose_message_action(latest, "Unsave message")
    within(latest) { assert_no_selector "[data-testid='saved-marker']" }

    find("nav a[href='#{organization_organization_saved_messages_path(@organization)}']").click
    assert_text "Nothing saved yet. Save a message from its menu to find it here."
    assert_not SavedMessage.exists?(user: @user)
  end
end
