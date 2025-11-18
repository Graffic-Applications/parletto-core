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

  def teardown
    # Clean up in reverse order of dependencies
    # This ensures children are destroyed before parents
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

  test "user creates channel and adds members" do
    assert_difference "Channel.count", 1 do
      post channels_path, params: {
        channel: { name: "New Channel" },
        member_ids: [ @user2.id ]
      }
    end

    channel = Channel.last
    @created_objects << channel
    assert channel.channel_memberships.exists?(user: @user)
    assert channel.channel_memberships.exists?(user: @user2)
  end

  test "user joins public channel" do
    channel = Channel.create!(name: "Public Channel", organization: @organization, kind: :public_channel)
    @created_objects << channel

    assert_difference "channel.channel_memberships.count", 1 do
      post join_channel_path(channel)
    end

    assert_redirected_to channel
  end

  test "user leaves channel" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.find_or_create_by!(user: @user, channel: channel) do |m|
      m.unread_count = 0
    end
    @created_objects << membership

    assert_difference "channel.channel_memberships.count", -1 do
      delete leave_channel_channel_path(channel)
    end

    assert_redirected_to channels_path
  end

  test "user archives channel" do
    channel = Channel.create!(name: "Test Channel", organization: @organization, created_by: @user)
    @created_objects << channel

    patch archive_channel_channel_path(channel), params: { format: :json }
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
      post channel_messages_path(channel), params: { message: { content: "<div>Test</div>" } }
    end

    message = Message.last
    @created_objects << message if message
  end
end
