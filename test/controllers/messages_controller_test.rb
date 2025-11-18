require "test_helper"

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

  test "should get index with pagination" do
    # Create some messages
    5.times do |i|
      message = Message.create!(
        user: @user,
        channel: @channel,
        content: "<div>Message #{i}</div>"
      )
      @created_objects << message
    end

    get channel_messages_url(@channel), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["html"]
    assert_not_nil json["has_more"]
  end

  test "should get index with before_id cursor" do
    msg1 = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>First</div>"
    )
    @created_objects << msg1
    travel 1.second do
      msg2 = Message.create!(
        user: @user,
        channel: @channel,
        content: "<div>Second</div>"
      )
      @created_objects << msg2

      get channel_messages_url(@channel), params: { format: :json, before_id: msg2.id }
      assert_response :success

      json = JSON.parse(response.body)
      assert json["success"]
    end
  end

  test "should create message" do
    assert_difference("Message.count") do
      post channel_messages_url(@channel), params: { message: { content: "<div>Test message</div>" } }
    end
    message = Message.last
    @created_objects << message if message
    assert_redirected_to channel_url(@channel)
  end

  test "should create message via JSON" do
    assert_difference("Message.count") do
      post channel_messages_url(@channel), params: { message: { content: "<div>Test message</div>" }, format: :json }
    end
    message = Message.last
    @created_objects << message if message

    assert_response :success
    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["html"]
  end

  test "should render message with timezone from cookie" do
    # Set timezone cookie to America/Denver (UTC-7)
    cookies["user_timezone"] = "America/Denver"

    # Create a message at a specific UTC time
    # 3:00 PM UTC = 8:00 AM Denver time
    travel_to Time.utc(2025, 11, 18, 15, 0, 0) do
      post channel_messages_url(@channel), params: { message: { content: "<div>Test message</div>" }, format: :json }
    end

    message = Message.last
    @created_objects << message if message

    assert_response :success
    json = JSON.parse(response.body)
    html = json["html"]

    # The HTML should contain the time in Denver timezone (8:00 AM), not UTC (3:00 PM)
    assert_match(/8:00 AM/, html)
    assert_no_match(/3:00 PM/, html)
  end

  test "should use UTC when no timezone cookie is set" do
    # Don't set timezone cookie - should default to UTC
    cookies.delete("user_timezone")

    # Create a message at a specific UTC time
    travel_to Time.utc(2025, 11, 18, 15, 0, 0) do
      post channel_messages_url(@channel), params: { message: { content: "<div>Test message</div>" }, format: :json }
    end

    message = Message.last
    @created_objects << message if message

    assert_response :success
    json = JSON.parse(response.body)
    html = json["html"]

    # Should show UTC time (3:00 PM)
    assert_match(/3:00 PM/, html)
  end

  test "should handle different timezones correctly" do
    # Test with Pacific Time (UTC-8)
    cookies["user_timezone"] = "America/Los_Angeles"

    # 4:00 PM UTC = 8:00 AM Pacific
    travel_to Time.utc(2025, 11, 18, 16, 0, 0) do
      post channel_messages_url(@channel), params: { message: { content: "<div>Test message</div>" }, format: :json }
    end

    message = Message.last
    @created_objects << message if message

    assert_response :success
    json = JSON.parse(response.body)
    html = json["html"]

    # Should show Pacific time (8:00 AM)
    assert_match(/8:00 AM/, html)
    assert_no_match(/4:00 PM/, html)
  end

  test "should handle invalid timezone gracefully" do
    # Set an invalid timezone
    cookies["user_timezone"] = "Invalid/Timezone"

    # Should still work, defaulting to UTC
    post channel_messages_url(@channel), params: { message: { content: "<div>Test message</div>" }, format: :json }

    message = Message.last
    @created_objects << message if message

    assert_response :success
    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["html"]
  end

  test "should not create message without channel access" do
    other_channel = Channel.create!(name: "Other Channel", organization: @organization)
    @created_objects << other_channel

    assert_no_difference("Message.count") do
      post channel_messages_url(other_channel), params: { message: { content: "<div>Test</div>" }, format: :json }
    end

    assert_response :forbidden
  end

  test "should not create message with invalid content" do
    assert_no_difference("Message.count") do
      post channel_messages_url(@channel), params: { message: { content: "" }, format: :json }
    end

    assert_response :unprocessable_entity
  end

  test "should get thread" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    get thread_channel_message_url(@channel, root), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["html"]
  end

  test "should get thread with replies" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root
    reply = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Reply</div>",
      thread_root: root
    )
    @created_objects << reply

    get thread_channel_message_url(@channel, root), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]
    assert_includes json["html"], "Reply"
  end

  test "should create thread reply" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root

    assert_difference("Message.count") do
      post replies_channel_message_url(@channel, root), params: {
        message: { content: "<div>Reply</div>" },
        format: :json
      }
    end
    reply = Message.last
    @created_objects << reply if reply

    assert_response :success
    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["html"]
  end

  test "should not create thread reply without channel access" do
    other_channel = Channel.create!(name: "Other Channel", organization: @organization)
    @created_objects << other_channel
    root = Message.create!(
      user: @user,
      channel: other_channel,
      content: "<div>Root</div>"
    )
    @created_objects << root

    assert_no_difference("Message.count") do
      post replies_channel_message_url(other_channel, root), params: {
        message: { content: "<div>Reply</div>" },
        format: :json
      }
    end

    assert_response :forbidden
  end

  test "should mark thread as read" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root
    participation = ThreadParticipation.create!(user: @user, root_message: root, unread_count: 5)
    @created_objects << participation

    post mark_read_channel_message_url(@channel, root), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]

    participation.reload
    assert_equal 0, participation.unread_count
  end

  test "should toggle thread mute" do
    root = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Root message</div>"
    )
    @created_objects << root
    participation = ThreadParticipation.create!(user: @user, root_message: root, muted: false)
    @created_objects << participation

    patch toggle_thread_mute_channel_message_url(@channel, root), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]
    assert json["muted"]

    participation.reload
    assert participation.muted
  end

  test "should add reaction" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    @created_objects << message

    assert_difference("Reaction.count") do
      post reactions_channel_message_url(@channel, message), params: {
        emoji: "👍",
        format: :json
      }
    end
    reaction = Reaction.last
    @created_objects << reaction if reaction

    assert_response :success
    json = JSON.parse(response.body)
    assert json["success"]
    assert_equal "added", json["action"]
  end

  test "should remove reaction" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test message</div>"
    )
    @created_objects << message
    reaction = Reaction.create!(message: message, user: @user, emoji: "👍")
    @created_objects << reaction

    assert_difference("Reaction.count", -1) do
      post reactions_channel_message_url(@channel, message), params: {
        emoji: "👍",
        format: :json
      }
    end

    assert_response :success
    json = JSON.parse(response.body)
    assert json["success"]
    assert_equal "removed", json["action"]
  end

  test "should not add reaction without channel access" do
    other_channel = Channel.create!(name: "Other Channel", organization: @organization)
    @created_objects << other_channel
    message = Message.create!(
      user: @user,
      channel: other_channel,
      content: "<div>Test</div>"
    )
    @created_objects << message

    assert_no_difference("Reaction.count") do
      post reactions_channel_message_url(other_channel, message), params: {
        emoji: "👍",
        format: :json
      }
    end

    assert_response :forbidden
  end

  test "should update message" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Original</div>"
    )
    @created_objects << message

    patch channel_message_url(@channel, message), params: {
      message: { content: "<div>Edited</div>" },
      format: :json
    }

    assert_response :success
    message.reload
    assert_includes message.content.to_s, "Edited"
  end

  test "should not update message if not owner" do
    message = Message.create!(
      user: @user2,
      channel: @channel,
      content: "<div>Original</div>"
    )
    @created_objects << message
    membership = ChannelMembership.create!(user: @user2, channel: @channel, unread_count: 0)
    @created_objects << membership

    patch channel_message_url(@channel, message), params: {
      message: { content: "<div>Edited</div>" },
      format: :json
    }

    assert_response :forbidden
  end

  test "should get edit form" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Test</div>"
    )
    @created_objects << message

    get edit_form_channel_message_url(@channel, message), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["html"]
  end

  test "should not get edit form if not owner" do
    message = Message.create!(
      user: @user2,
      channel: @channel,
      content: "<div>Test</div>"
    )
    @created_objects << message
    membership = ChannelMembership.create!(user: @user2, channel: @channel, unread_count: 0)
    @created_objects << membership

    get edit_form_channel_message_url(@channel, message), params: { format: :json }
    assert_response :forbidden
  end

  test "should get edit history" do
    message = Message.create!(
      user: @user,
      channel: @channel,
      content: "<div>Original</div>"
    )
    @created_objects << message
    edit = MessageEdit.create!(message: message, content: "<div>First edit</div>", edited_at: Time.current)
    @created_objects << edit

    get edit_history_channel_message_url(@channel, message), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["success"]
    assert_not_nil json["html"]
  end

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
    @created_objects << member_user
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

    # Log in as member user
    log_in_as member_user

    get channel_message_url(@channel, message), params: { format: :json }
    assert_response :forbidden

    json = JSON.parse(response.body)
    assert_includes json["errors"].to_s, "Only organization owners"
  end

  test "should show deleted message with media attachments" do
    # Create a message with ActionText attachment tag (simulated)
    # The helper method processes action-text-attachment tags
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
    # Content should be processed HTML (not raw ActionText)
    assert json["message"]["content"].is_a?(String)
    # The helper should process the attachment tag
    assert_includes json["message"]["content"], "test.jpg"
  end
end
