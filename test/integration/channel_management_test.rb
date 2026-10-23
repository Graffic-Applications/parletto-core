require "test_helper"

class ChannelManagementTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-channel-management-integration-test@example.com", "Test User One")
    @user2 = create_user("test2-channel-management-integration-test@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    membership = OrganizationMembership.create!(user: @user2, organization: @organization, role: "member")
    @created_objects << membership
    log_in_as(@user)
  end

  test "user creates channel and adds members" do
    assert_difference "Channel.count", 1 do
      post api_v1_channels_path, params: {
        channel: { name: "New Channel" },
        member_ids: [ @user2.id ],
        format: :json
      }
    end

    channel = Channel.last
    @created_objects << channel
    assert channel.channel_memberships.exists?(user: @user)
    assert channel.channel_memberships.exists?(user: @user2)
  end

  test "adding members with a JSON body of only member_ids succeeds" do
    channel = create_channel("Add People Channel")
    @created_objects << ChannelMembership.find_or_create_by!(user: @user, channel: channel)

    patch api_v1_channel_path(channel), params: { member_ids: [ @user2.id ] }, as: :json

    assert_response :success
    assert response.parsed_body["success"]
    assert channel.channel_memberships.exists?(user: @user2)
    assert_equal "Add People Channel", channel.reload.name
  end

  test "renaming a channel with a JSON body updates the name" do
    channel = create_channel("Old Name")
    @created_objects << ChannelMembership.find_or_create_by!(user: @user, channel: channel)

    patch api_v1_channel_path(channel), params: { channel: { name: "New Name" } }, as: :json

    assert_response :success
    assert_equal "New Name", channel.reload.name
  end

  test "user joins public channel" do
    channel = Channel.create!(name: "Public Channel", organization: @organization, kind: :public_channel)
    @created_objects << channel

    assert_difference "channel.channel_memberships.count", 1 do
      post join_api_v1_channel_path(channel), params: { format: :json }
    end

    assert_response :success
  end

  test "user leaves channel" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.find_or_create_by!(user: @user, channel: channel) do |m|
      m.unread_count = 0
    end
    @created_objects << membership

    assert_difference "channel.channel_memberships.count", -1 do
      delete leave_api_v1_channel_path(channel), params: { format: :json }
    end

    assert_response :success
  end

  test "user archives channel" do
    channel = Channel.create!(name: "Test Channel", organization: @organization, created_by: @user)
    @created_objects << channel

    patch archive_api_v1_channel_path(channel), params: { format: :json }
    assert_response :success

    channel.reload
    assert channel.archived?
  end

  test "user posts message in channel" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.find_or_create_by!(user: @user, channel: channel) do |m|
      m.unread_count = 0
    end
    @created_objects << membership

    assert_difference "Message.count", 1 do
      post api_v1_channel_messages_path(channel), params: {
        message: { content: "<div>Test</div>" },
        format: :json
      }
    end

    message = Message.last
    @created_objects << message if message
  end
end
