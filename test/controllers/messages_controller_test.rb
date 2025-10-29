require "test_helper"

class MessagesControllerTest < ActionDispatch::IntegrationTest
  test "should create message" do
    channel = channels(:one)
    assert_difference("Message.count") do
      post channel_messages_url(channel), params: { message: { content: "<div>Test message</div>" } }
    end
    assert_redirected_to channel_url(channel)
  end
end
