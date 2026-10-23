require "application_system_test_case"

# PCORE-127: a message link opens the channel at that message, even when it is
# older than the first page of history, and highlights it.
class MessageLinksSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("message-links-system@example.com", "Message Links System")
    @organization = create_organization("Message Links Org")
    @channel = create_channel("message-links-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @messages = Array.new(60) do |i|
      Message.create!(user: @user, channel: @channel, content: "<div>History line #{i}</div>")
    end
    log_in_as(@user)
  end

  test "a link to a message beyond the first page scrolls to it and highlights it" do
    old = @messages[5]

    visit organization_organization_channel_path(@organization, @channel, message: old.id)

    within("#messages") do
      assert_selector "[data-message-id='#{old.id}'][data-link-highlight]", text: "History line 5"
      assert_no_text "History line 59"
    end

    click_on "Jump to latest messages"

    within("#messages") { assert_text "History line 59" }
    assert_no_button "Jump to latest messages"
  end

  test "a link to a reply opens its thread with the reply highlighted" do
    root = @messages[3]
    reply = Message.create!(user: @user, channel: @channel, thread_root: root, content: "<div>Linked reply text</div>")

    visit organization_organization_channel_thread_path(@organization, @channel, root, message: reply.id)

    assert_selector "[data-message-id='#{reply.id}'][data-link-highlight]", text: "Linked reply text"
    within("#messages") { assert_text "History line 3" }
  end
end
