require "application_system_test_case"

class MessagingTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-messaging@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  test "user can view messages" do
    Message.create!(user: @user, channel: @channel, content: "<div>Test message</div>")

    visit organization_organization_channel_path(@organization, @channel)

    assert_text "Test message"
  end

  test "user can send message" do
    visit organization_organization_channel_path(@organization, @channel)

    editor = find("trix-editor")
    editor.click
    editor.send_keys("Hello, world!", :enter)

    within("#messages") { assert_selector "[data-message-id]", text: "Hello, world!" }
    assert_includes @channel.messages.last.content.to_s, "Hello, world!"
  end
end
