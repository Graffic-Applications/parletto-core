require "test_helper"

class MessagesControllerTest < ActionDispatch::IntegrationTest
  test "should create message" do
    chat_room = chat_rooms(:one)
    assert_difference('Message.count') do
      post chat_room_messages_url(chat_room), params: { message: { content: "Test message", user_id: users(:one).id } }
    end
    assert_redirected_to chat_room_url(chat_room)
  end
end
