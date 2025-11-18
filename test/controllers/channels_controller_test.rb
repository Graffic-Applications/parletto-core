require "test_helper"

class ChannelsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-channels@example.com", "Test User One")
    @user2 = create_user("test2-channels@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    org_membership = OrganizationMembership.find_or_create_by!(user: @user2, organization: @organization) do |om|
      om.role = "member"
    end
    @created_objects << org_membership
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

  test "should get index" do
    get channels_url
    assert_response :success
  end

  test "should get show" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    @created_objects << membership
    get channel_url(channel)
    assert_response :success
  end

  test "should not show deleted channel" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    @created_objects << membership
    channel.update!(deleted_at: Time.current)

    get channel_url(channel)
    assert_redirected_to channels_path
  end

  test "should not show channel without membership" do
    channel = Channel.create!(name: "Private Channel", organization: @organization, kind: :private_channel)
    @created_objects << channel

    get channel_url(channel)
    assert_redirected_to channels_path
  end

  test "should create public channel" do
    assert_difference("Channel.count") do
      post channels_url, params: { channel: { name: "Test Channel" } }
    end
    channel = Channel.last
    @created_objects << channel
    assert_redirected_to channel_url(channel)
    assert channel.public_channel?
  end

  test "should create private channel" do
    assert_difference("Channel.count") do
      post channels_url, params: { channel: { name: "Private Channel", private: "1" } }
    end
    channel = Channel.last
    @created_objects << channel
    assert channel.private_channel?
  end

  test "should add creator to channel" do
    post channels_url, params: { channel: { name: "Test Channel" } }
    channel = Channel.last
    @created_objects << channel
    assert channel.channel_memberships.exists?(user: @user)
  end

  test "should add selected members to channel" do
    post channels_url, params: {
      channel: { name: "Test Channel" },
      member_ids: [ @user2.id ]
    }
    channel = Channel.last
    @created_objects << channel
    assert channel.channel_memberships.exists?(user: @user2)
  end

  test "should get members" do
    channel = create_channel("Test Channel")
    membership1 = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    membership2 = ChannelMembership.create!(user: @user2, channel: channel, unread_count: 0)
    @created_objects << membership1 << membership2

    get members_channel_url(channel), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json.is_a?(Array)
    assert_not_includes json.map { |m| m["id"] }, @user.id
  end

  test "should join public channel" do
    channel = Channel.create!(name: "Public Channel", organization: @organization, kind: :public_channel)
    @created_objects << channel

    assert_difference "channel.channel_memberships.count", 1 do
      post join_channel_url(channel)
    end
    assert_redirected_to channel
  end

  test "should not join private channel" do
    channel = Channel.create!(name: "Private Channel", organization: @organization, kind: :private_channel)
    @created_objects << channel

    post join_channel_url(channel)
    assert_redirected_to channels_path
  end

  test "should leave channel" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    @created_objects << membership

    assert_difference "channel.channel_memberships.count", -1 do
      delete leave_channel_channel_url(channel)
    end
    assert_redirected_to channels_path
  end

  test "should toggle mute" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0, muted: false)
    @created_objects << membership

    patch toggle_channel_mute_channel_url(channel), params: { format: :json }
    assert_response :success

    membership.reload
    assert membership.muted
  end

  test "should archive channel" do
    channel = Channel.create!(name: "Test Channel", organization: @organization, created_by: @user)
    @created_objects << channel

    patch archive_channel_channel_url(channel), params: { format: :json }
    assert_response :success

    channel.reload
    assert channel.archived?
  end

  test "should not archive General channel" do
    general = @organization.channels.find_by(name: "General")

    patch archive_channel_channel_url(general), params: { format: :json }
    assert_response :forbidden
  end

  test "should unarchive channel" do
    channel = Channel.create!(name: "Test Channel", organization: @organization, created_by: @user, archived_at: Time.current)
    @created_objects << channel

    patch unarchive_channel_channel_url(channel), params: { format: :json }
    assert_response :success

    channel.reload
    assert_not channel.archived?
  end

  test "should update channel by adding members" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    @created_objects << membership

    patch channel_url(channel), params: {
      member_ids: [ @user2.id ],
      format: :json
    }
    assert_response :success

    assert channel.channel_memberships.exists?(user: @user2)
  end

  test "should delete channel" do
    channel = Channel.create!(name: "Test Channel", organization: @organization, created_by: @user)
    @created_objects << channel

    delete channel_url(channel), params: { format: :json }
    assert_response :success

    channel.reload
    assert channel.deleted?
  end

  test "should not delete General channel" do
    general = @organization.channels.find_by(name: "General")

    delete channel_url(general), params: { format: :json }
    assert_response :forbidden
  end

  test "should search channels" do
    channel1 = Channel.create!(name: "Test Channel", organization: @organization, kind: :public_channel)
    channel2 = Channel.create!(name: "Another Channel", organization: @organization, kind: :public_channel)
    @created_objects << channel1 << channel2

    get search_channels_url, params: { q: "Test", format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["channels"].is_a?(Array)
    assert json["channels"].any? { |c| c["name"] == "Test Channel" }
  end

  test "should check existing DM" do
    dm = Channel.create!(organization: @organization, kind: :dm)
    @created_objects << dm
    membership1 = ChannelMembership.create!(channel: dm, user: @user)
    membership2 = ChannelMembership.create!(channel: dm, user: @user2)
    @created_objects << membership1 << membership2

    get check_existing_dm_url, params: {
      member_ids: [ @user2.id ],
      format: :json
    }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["exists"]
    assert_equal dm.id, json["channel_id"]
  end

  test "should create DM" do
    assert_difference "Channel.where(kind: :dm).count", 1 do
      post create_dm_url, params: {
        member_ids: [ @user2.id ],
        format: :json
      }
    end

    dm = Channel.where(kind: :dm).last
    @created_objects << dm if dm
    assert_response :success
    json = JSON.parse(response.body)
    assert json["success"]
  end
end
