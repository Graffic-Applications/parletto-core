require "test_helper"

class ChannelsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @user = users(:one)
    @organization = organizations(:one)
    log_in_as(@user)
  end

  test "should get index" do
    get channels_url
    assert_response :success
  end

  test "should get show" do
    channel = channels(:one)
    get channel_url(channel)
    assert_response :success
  end

  test "should create channel" do
    assert_difference("Channel.count") do
      post channels_url, params: { channel: { name: "Test Channel" } }
    end
    assert_redirected_to channel_url(Channel.last)
  end

  private

  def log_in_as(user)
    post login_path, params: { session: { email: user.email, password: "password123" } }
  end
end
