require "test_helper"

class ChatRoomsControllerTest < ActionDispatch::IntegrationTest
  test "should get index" do
    get chat_rooms_url
    assert_response :success
  end

  test "should get show" do
    chat_room = chat_rooms(:one)
    get chat_room_url(chat_room)
    assert_response :success
  end

  test "should get new" do
    get new_chat_room_url
    assert_response :success
  end

  test "should create chat room" do
    assert_difference('ChatRoom.count') do
      post chat_rooms_url, params: { chat_room: { name: "Test Room" } }
    end
    assert_redirected_to chat_room_url(ChatRoom.last)
  end
end
