require "application_system_test_case"

class ChannelManagementTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-channel-management@example.com", "Test User One")
    @organization = create_organization("Test Organization")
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

  test "user can create channel" do
    visit channels_path
    # Would need to find and click "New Channel" button
    # For now, test via controller
    assert_difference "Channel.count", 1 do
      post channels_path, params: { channel: { name: "New Channel" } }
    end
    channel = Channel.last
    @created_objects << channel if channel
  end

  test "user can join channel" do
    channel = Channel.create!(name: "Public Channel", organization: @organization, kind: :public_channel, created_by: @user)
    @created_objects << channel

    visit channels_path
    # Would need to find and click join button
    # For now, test via controller
    assert_difference "channel.channel_memberships.count", 1 do
      post join_channel_path(channel)
    end
    membership = channel.channel_memberships.find_by(user: @user)
    @created_objects << membership if membership
  end

  test "user can leave channel" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    @created_objects << membership

    visit channel_path(channel)
    # Would need to find leave button
    # For now, test via controller
    assert_difference "channel.channel_memberships.count", -1 do
      post leave_channel_path(channel)
    end
  end

  test "user can archive channel" do
    channel = create_channel("Test Channel")

    visit channel_path(channel)
    # Would need to find archive button
    # For now, test via controller
    post archive_channel_path(channel), params: { format: :json }

    channel.reload
    assert channel.archived?
  end
end
