require "test_helper"

class ChannelsControllerTest < ActionDispatch::IntegrationTest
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
    assert_difference('Channel.count') do
      post channels_url, params: { channel: { name: "Test Channel" } }
    end
    assert_redirected_to channel_url(Channel.last)
  end
end


