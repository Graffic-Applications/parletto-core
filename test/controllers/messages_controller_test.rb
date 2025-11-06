require "test_helper"

class MessagesControllerTest < ActionDispatch::IntegrationTest
  def setup
    @user = users(:one)
    @organization = organizations(:one)
    @channel = channels(:one)
    log_in_as(@user)
  end

  test "should create message" do
    assert_difference("Message.count") do
      post channel_messages_url(@channel), params: { message: { content: "<div>Test message</div>" } }
    end
    assert_redirected_to channel_url(@channel)
  end

  private

  def log_in_as(user)
    post login_path, params: { session: { email: user.email, password: "password123" } }
  end
end
