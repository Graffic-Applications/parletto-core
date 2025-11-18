require "test_helper"

class ApplicationControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test-timezone@example.com", "Test User")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel) { |cm| cm.unread_count = 0 }
    @created_objects << membership
    log_in_as @user
  end

  test "set_time_zone reads timezone from cookie" do
    cookies["user_timezone"] = "America/Denver"

    get channel_path(@channel)

    assert_response :success
    # Time.zone should be set to America/Denver
    assert_equal "America/Denver", Time.zone.name
  end

  test "set_time_zone defaults to UTC when no cookie is set" do
    cookies.delete("user_timezone")

    get channel_path(@channel)

    assert_response :success
    # Time.zone should default to UTC
    assert_equal "UTC", Time.zone.name
  end

  test "set_time_zone handles invalid timezone gracefully" do
    cookies["user_timezone"] = "Invalid/Timezone"

    get channel_path(@channel)

    assert_response :success
    # Should fall back to UTC
    assert_equal "UTC", Time.zone.name
  end

  test "set_time_zone works with different timezone formats" do
    # Test with string key
    cookies["user_timezone"] = "America/Los_Angeles"

    get channel_path(@channel)

    assert_response :success
    assert_equal "America/Los_Angeles", Time.zone.name
  end
end
