require "test_helper"

class ErrorHandlerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-errors@example.com", "Test User One")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel) do |cm|
      cm.unread_count = 0
    end
    @created_objects << membership
    log_in_as(@user)
  end

  def teardown
    # Clean up in reverse order of dependencies
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
  end

  test "should handle record invalid for JSON requests" do
    post channel_messages_path(@channel), params: {
      message: { content: "" },
      format: :json
    }
    assert_response :unprocessable_entity

    json = JSON.parse(response.body)
    assert_not json["success"]
    assert_not_empty json["errors"]
  end

  test "render_error should return JSON error response" do
    # Test through a controller action that uses render_error
    other_channel = Channel.create!(name: "Other", organization: @organization, created_by: @user)
    @created_objects << other_channel
    post channel_messages_path(other_channel), params: {
      message: { content: "<div>Test</div>" },
      format: :json
    }

    assert_response :forbidden
    json = JSON.parse(response.body)
    assert_not json["success"]
    assert_not_empty json["errors"]
  end

  test "render_success should return JSON success response" do
    # Test through a controller action that uses render_success
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test</div>"
    )
    @created_objects << message

    post mark_read_channel_message_path(@channel, message), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]
  end
end
