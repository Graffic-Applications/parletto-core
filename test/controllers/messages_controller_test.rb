require "test_helper"

# Tests for MessagesController legacy endpoints.
# Most message functionality has moved to Api::V1::MessagesController.
# This controller only retains the admin endpoint for viewing deleted messages.
class MessagesControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-messages@example.com", "Test User One")
    @user2 = create_user("test2-messages@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    @channel = create_channel("Test Channel")
    membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel) { |cm| cm.unread_count = 0 }
    @created_objects << membership
    log_in_as @user
  end

  # ==========================================================================
  # Show deleted message (admin-only endpoint)
  # ==========================================================================

  test "should show deleted message content for organization owner" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    @created_objects << message
    # Delete the message
    message.update_column(:deleted_at, Time.current)

    get channel_message_url(@channel, message), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["message"]
    assert_equal message.id, json["message"]["id"]
    assert_not_nil json["message"]["content"]
    assert_equal @user.name, json["message"]["user"]["name"]
  end

  test "should not show deleted message content for non-owner" do
    # Create a member user (not owner)
    member_user = create_user("member-messages@example.com", "Member User")
    membership = OrganizationMembership.create!(user: member_user, organization: @organization, role: "member")
    @created_objects << membership
    channel_membership = ChannelMembership.create!(user: member_user, channel: @channel, unread_count: 0)
    @created_objects << channel_membership

    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    @created_objects << message
    # Delete the message
    message.update_column(:deleted_at, Time.current)

    # Verify member_user is not an owner
    assert_not member_user.owner_of?(@organization), "member_user should not be owner"

    # Log in as member user
    delete logout_path # Log out current user first
    log_in_as member_user

    get channel_message_url(@channel, message), params: { format: :json }
    assert_response :forbidden

    json = JSON.parse(response.body)
    assert_includes json["errors"].to_s, "Only organization owners"
  end

  test "should show deleted message with media attachments" do
    # Create a message with ActionText attachment tag (simulated)
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<action-text-attachment sgid=\"test\" url=\"https://example.com/file.jpg\" content-type=\"image/jpeg\" filename=\"test.jpg\"></action-text-attachment>"
    )
    @created_objects << message
    # Delete the message
    message.update_column(:deleted_at, Time.current)

    get channel_message_url(@channel, message), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["message"]
    assert_not_nil json["message"]["content"]
    # Content should be processed HTML
    assert json["message"]["content"].is_a?(String)
    assert_includes json["message"]["content"], "test.jpg"
  end

  test "should not show message without channel access" do
    other_channel = Channel.create!(name: "Other Channel", organization: @organization)
    @created_objects << other_channel
    message = Message.create!(
      user: @user,
      channel: other_channel,
      content: "<div>Test</div>"
    )
    @created_objects << message

    get channel_message_url(other_channel, message), params: { format: :json }
    assert_response :forbidden
  end
end
