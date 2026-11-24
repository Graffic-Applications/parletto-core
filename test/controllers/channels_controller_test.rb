require "test_helper"

class ChannelsControllerTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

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

  test "should render the shell for a deleted channel" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    @created_objects << membership
    channel.update!(deleted_at: Time.current)

    get channel_url(channel)
    assert_response :success
  end

  test "should render the shell for a channel without membership" do
    channel = Channel.create!(name: "Private Channel", organization: @organization, kind: :private_channel)
    @created_objects << channel

    get channel_url(channel)
    assert_response :success
  end

  test "should create public channel" do
    assert_difference("Channel.count") do
      post api_v1_channels_path, params: {
        channel: { name: "Test Channel" },
        format: :json
      }
    end
    channel = Channel.last
    @created_objects << channel
    assert_response :success
    json = JSON.parse(response.body)
    assert json["success"]
    assert_equal channel.id, json.dig("channel", "id")
    assert_equal channel_path(channel), json["redirect_url"]
    assert channel.public_channel?
  end

  test "should create private channel" do
    assert_difference("Channel.count") do
      post api_v1_channels_path, params: {
        channel: { name: "Private Channel", private: "1" },
        format: :json
      }
    end
    channel = Channel.last
    @created_objects << channel
    assert channel.private_channel?
  end

  test "should add creator to channel" do
    post api_v1_channels_path, params: {
      channel: { name: "Test Channel" },
      format: :json
    }
    channel = Channel.last
    @created_objects << channel
    assert channel.channel_memberships.exists?(user: @user)
  end

  test "should add selected members to channel" do
    post api_v1_channels_path, params: {
      channel: { name: "Test Channel" },
      member_ids: [ @user2.id ],
      format: :json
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

    get members_api_v1_channel_path(channel), params: { format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json.is_a?(Array)
    assert_not_includes json.map { |m| m["id"] }, @user.id
  end

  test "should join public channel" do
    channel = Channel.create!(name: "Public Channel", organization: @organization, kind: :public_channel)
    @created_objects << channel

    assert_difference "channel.channel_memberships.count", 1 do
      post join_api_v1_channel_path(channel), params: { format: :json }
    end
    assert_response :success
    json = JSON.parse(response.body)
    assert json["success"]
  end

  test "should not join private channel" do
    channel = Channel.create!(name: "Private Channel", organization: @organization, kind: :private_channel)
    @created_objects << channel

    ChannelMembership.create!(channel: channel, user: @user2)

    assert_no_difference "ChannelMembership.count" do
      post join_api_v1_channel_path(channel), params: { format: :json }
    end
    assert_response :forbidden
    assert_not ChannelMembership.exists?(channel: channel, user: @user)
  end

  test "should not join a DM the user is not in" do
    user3 = create_user("test3-channels@example.com", "Test User Three")
    @created_objects << OrganizationMembership.create!(user: user3, organization: @organization, role: "member")
    dm = Channel.create!(organization: @organization, kind: :dm)
    @created_objects << dm
    ChannelMembership.create!(channel: dm, user: @user2)
    ChannelMembership.create!(channel: dm, user: user3)

    assert_no_difference "ChannelMembership.count" do
      post join_api_v1_channel_path(dm), params: { format: :json }
    end
    assert_response :forbidden
    assert_not ChannelMembership.exists?(channel: dm, user: @user)
  end

  test "should not join a deleted public channel" do
    channel = Channel.create!(name: "Deleted Channel", organization: @organization, kind: :public_channel, deleted_at: Time.current)
    @created_objects << channel

    assert_no_difference "ChannelMembership.count" do
      post join_api_v1_channel_path(channel), params: { format: :json }
    end
    assert_response :not_found
  end

  test "should join an archived public channel" do
    channel = Channel.create!(name: "Archived Channel", organization: @organization, kind: :public_channel, archived_at: Time.current)
    @created_objects << channel

    assert_difference "channel.channel_memberships.count", 1 do
      post join_api_v1_channel_path(channel), params: { format: :json }
    end
    assert_response :success
  end

  test "should leave channel" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    @created_objects << membership

    assert_difference "channel.channel_memberships.count", -1 do
      delete leave_api_v1_channel_path(channel), params: { format: :json }
    end
    assert_response :success
  end

  test "should toggle mute" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0, muted: false)
    @created_objects << membership

    patch toggle_mute_api_v1_channel_path(channel), params: { format: :json }
    assert_response :success

    membership.reload
    assert membership.muted
  end

  test "should archive channel" do
    channel = Channel.create!(name: "Test Channel", organization: @organization, created_by: @user)
    @created_objects << channel

    patch archive_api_v1_channel_path(channel), params: { format: :json }
    assert_response :success

    channel.reload
    assert channel.archived?
  end

  test "should not archive General channel" do
    general = @organization.channels.find_by(name: "General")

    patch archive_api_v1_channel_path(general), params: { format: :json }
    assert_response :forbidden
  end

  test "should unarchive channel" do
    channel = Channel.create!(name: "Test Channel", organization: @organization, created_by: @user, archived_at: Time.current)
    @created_objects << channel

    patch unarchive_api_v1_channel_path(channel), params: { format: :json }
    assert_response :success

    channel.reload
    assert_not channel.archived?
  end

  test "should update channel by adding members" do
    channel = create_channel("Test Channel")
    membership = ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)
    @created_objects << membership

    patch api_v1_channel_path(channel), params: {
      member_ids: [ @user2.id ],
      format: :json
    }
    assert_response :success

    assert channel.channel_memberships.exists?(user: @user2)
  end

  test "should delete channel" do
    channel = Channel.create!(name: "Test Channel", organization: @organization, created_by: @user)
    @created_objects << channel

    delete api_v1_channel_path(channel), params: { format: :json }
    assert_response :success

    channel.reload
    assert channel.deleted?
  end

  test "should not delete General channel" do
    general = @organization.channels.find_by(name: "General")

    delete api_v1_channel_path(general), params: { format: :json }
    assert_response :forbidden
  end

  test "should search channels" do
    channel1 = Channel.create!(name: "Test Channel", organization: @organization, kind: :public_channel)
    channel2 = Channel.create!(name: "Another Channel", organization: @organization, kind: :public_channel)
    @created_objects << channel1 << channel2

    get search_api_v1_channels_path, params: { q: "Test", format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert json["channels"].is_a?(Array)
    assert json["channels"].any? { |c| c["name"] == "Test Channel" }
  end

  test "search includes the user's DMs named after the other members" do
    dm = Channel.create!(organization: @organization, kind: :dm)
    other_dm = Channel.create!(organization: @organization, kind: :dm)
    @created_objects << dm << other_dm
    @created_objects << ChannelMembership.create!(channel: dm, user: @user)
    @created_objects << ChannelMembership.create!(channel: dm, user: @user2)
    # A DM the user isn't in stays out
    @created_objects << ChannelMembership.create!(channel: other_dm, user: @user2)

    get search_api_v1_channels_path, params: { q: @user2.name, format: :json }
    assert_response :success

    json = JSON.parse(response.body)
    assert_equal [ [ dm.id, @user2.name ] ], json["direct_messages"].map { |d| [ d["id"], d["name"] ] }

    get search_api_v1_channels_path, params: { q: "zzzz-no-match", format: :json }
    assert_equal [], JSON.parse(response.body)["direct_messages"]
  end

  test "the direct message list names the other members' ids for their online dot" do
    dm = Channel.create!(organization: @organization, kind: :dm)
    @created_objects << dm
    @created_objects << ChannelMembership.create!(channel: dm, user: @user)
    @created_objects << ChannelMembership.create!(channel: dm, user: @user2)

    get direct_messages_api_v1_channels_path, params: { format: :json }
    assert_response :success

    listed = JSON.parse(response.body)["channels"].find { |c| c["id"] == dm.id }
    assert_equal [ @user2.id ], listed["dm_user_ids"]
  end

  test "should check existing DM" do
    dm = Channel.create!(organization: @organization, kind: :dm)
    @created_objects << dm
    membership1 = ChannelMembership.create!(channel: dm, user: @user)
    membership2 = ChannelMembership.create!(channel: dm, user: @user2)
    @created_objects << membership1 << membership2

    get check_existing_dm_api_v1_channels_path, params: {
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
      post create_dm_api_v1_channels_path, params: {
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

  # Users added to a channel or DM hear about it on their
  # NotificationsChannel stream, so their sidebar updates without a reload.
  def new_channel_broadcasts_for(user)
    broadcasts(NotificationsChannel.broadcasting_for(user))
      .map { |b| JSON.parse(b) }
      .select { |payload| payload["type"] == "new_channel" }
  end

  test "creating a channel with members broadcasts new_channel to the added members" do
    post api_v1_channels_path, params: {
      channel: { name: "Release Planning", private: "1" },
      member_ids: [ @user2.id ],
      format: :json
    }
    channel = Channel.last
    @created_objects << channel

    payloads = new_channel_broadcasts_for(@user2)
    assert_equal 1, payloads.size
    assert_equal channel.id, payloads.first["channel_id"]
    assert_equal "private_channel", payloads.first["channel_kind"]
    assert_equal @organization.id, payloads.first["organization_id"]
    assert_empty new_channel_broadcasts_for(@user)
  end

  test "adding members via PATCH broadcasts new_channel only to newly added members" do
    channel = create_channel("Test Channel")
    @created_objects << ChannelMembership.create!(user: @user, channel: channel, unread_count: 0)

    patch api_v1_channel_path(channel), params: { member_ids: [ @user.id, @user2.id ], format: :json }
    assert_response :success

    assert_equal [ channel.id ], new_channel_broadcasts_for(@user2).map { |p| p["channel_id"] }
    assert_empty new_channel_broadcasts_for(@user)

    # Re-adding an existing member sends nothing new
    patch api_v1_channel_path(channel), params: { member_ids: [ @user2.id ], format: :json }
    assert_equal 1, new_channel_broadcasts_for(@user2).size
  end

  test "joining a public channel broadcasts new_channel to the joiner" do
    channel = Channel.create!(name: "Public Channel", organization: @organization, kind: :public_channel)
    @created_objects << channel

    post join_api_v1_channel_path(channel), params: { format: :json }
    assert_response :success

    assert_equal [ channel.id ], new_channel_broadcasts_for(@user).map { |p| p["channel_id"] }
  end

  test "creating a DM broadcasts new_channel with the organization to every member" do
    post create_dm_api_v1_channels_path, params: { member_ids: [ @user2.id ], format: :json }
    dm = Channel.where(kind: :dm).last
    @created_objects << dm

    payload = new_channel_broadcasts_for(@user2).last
    assert_equal dm.id, payload["channel_id"]
    assert_equal "dm", payload["channel_kind"]
    assert_equal @organization.id, payload["organization_id"]
    assert_equal @user.name, payload["dm_display_name"]
    assert_equal 1, new_channel_broadcasts_for(@user).size
  end

  # Renaming a channel validates the name like create does and
  # tells everyone who can see the channel, so sidebars and headers update live.
  def channel_updated_broadcasts_for(user)
    broadcasts(NotificationsChannel.broadcasting_for(user))
      .map { |b| JSON.parse(b) }
      .select { |payload| payload["type"] == "channel_updated" }
  end

  def rename(channel, name)
    patch api_v1_channel_path(channel), params: { channel: { name: name } }, as: :json
  end

  test "renaming a channel stores the trimmed name and returns it" do
    channel = create_channel("release-planning")
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)

    rename(channel, "  launch-planning  ")

    assert_response :success
    assert_equal "launch-planning", response.parsed_body.dig("channel", "name")
    assert_equal "launch-planning", channel.reload.name
  end

  test "renaming a channel validates the name the way create does" do
    channel = create_channel("release-planning")
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)

    [ "x", "a" * 101 ].each do |name|
      rename(channel, name)
      assert_response :unprocessable_entity
      assert response.parsed_body["errors"].any? { |e| e.start_with?("Name is too") }, name
      assert_equal "release-planning", channel.reload.name
    end

    post api_v1_channels_path, params: { channel: { name: "x" } }, as: :json
    assert_response :unprocessable_entity
  end

  test "the General channel can't be renamed and no channel can take its name" do
    general = @organization.channels.find_by!(name: "General")
    ChannelMembership.find_or_create_by!(user: @user, channel: general)

    rename(general, "lobby")
    assert_response :unprocessable_entity
    assert_equal "General", general.reload.name

    get api_v1_channel_path(general), as: :json
    assert_equal false, response.parsed_body.dig("channel", "can_rename")
    assert_equal true, response.parsed_body.dig("channel", "can_add_members")

    channel = create_channel("release-planning")
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)
    rename(channel, "General")
    assert_response :unprocessable_entity
    assert_equal "release-planning", channel.reload.name

    get api_v1_channel_path(channel), as: :json
    assert_equal true, response.parsed_body.dig("channel", "can_rename")
  end

  test "renaming a public channel broadcasts channel_updated to the organization" do
    channel = create_channel("release-planning")
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)

    rename(channel, "launch-planning")
    assert_response :success

    [ @user, @user2 ].each do |user|
      payloads = channel_updated_broadcasts_for(user)
      assert_equal 1, payloads.size, user.name
      assert_equal channel.id, payloads.first["channel_id"]
      assert_equal "launch-planning", payloads.first["channel_name"]
      assert_equal "public_channel", payloads.first["channel_kind"]
      assert_equal @organization.id, payloads.first["organization_id"]
    end
  end

  test "renaming a private channel broadcasts channel_updated only to its members" do
    outsider = create_user("test3-channels@example.com", "Test User Three")
    @created_objects << OrganizationMembership.create!(user: outsider, organization: @organization, role: "member")
    channel = Channel.create!(name: "secret-plans", kind: :private_channel, organization: @organization, created_by: @user)
    @created_objects << channel
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)
    @created_objects << ChannelMembership.create!(user: @user2, channel: channel)

    rename(channel, "still-secret")
    assert_response :success

    assert_equal [ "still-secret" ], channel_updated_broadcasts_for(@user2).map { |p| p["channel_name"] }
    assert_equal 1, channel_updated_broadcasts_for(@user).size
    assert_empty channel_updated_broadcasts_for(outsider)
  end

  test "a refused, failed or unchanged rename broadcasts nothing" do
    channel = create_channel("release-planning")
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)

    rename(channel, "x")
    rename(channel, "release-planning")
    assert_response :success
    patch api_v1_channel_path(channel), params: { member_ids: [ @user2.id ] }, as: :json
    assert_response :success

    dm = Channel.find_or_create_dm([ @user.id, @user2.id ], @organization)
    @created_objects << dm
    rename(dm, "our-dm")
    assert_response :forbidden

    assert_empty channel_updated_broadcasts_for(@user)
    assert_empty channel_updated_broadcasts_for(@user2)
  end

  def set_topic(channel, description)
    patch api_v1_channel_path(channel), params: { channel: { description: description } }, as: :json
  end

  test "index, show and search include the description" do
    channel = create_channel("release-planning")
    channel.update!(description: "Shipping the next release")
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)

    get api_v1_channels_path, as: :json
    listed = response.parsed_body["channels"].find { |c| c["id"] == channel.id }
    assert_equal "Shipping the next release", listed["description"]

    get api_v1_channel_path(channel), as: :json
    assert_equal "Shipping the next release", response.parsed_body.dig("channel", "description")
    assert_equal true, response.parsed_body.dig("channel", "can_edit_description")

    get search_api_v1_channels_path, params: { q: "release" }, as: :json
    found = response.parsed_body["channels"].find { |c| c["id"] == channel.id }
    assert_equal "Shipping the next release", found["description"]
  end

  test "show says who created the channel and whether it is General, for the intro" do
    channel = create_channel("release-planning")
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)

    get api_v1_channel_path(channel), as: :json
    assert_equal({ "id" => @user.id, "name" => "Test User One" }, response.parsed_body.dig("channel", "created_by"))
    assert_equal false, response.parsed_body.dig("channel", "general")

    channel.update_column(:created_by_id, nil)
    get api_v1_channel_path(channel), as: :json
    assert_nil response.parsed_body.dig("channel", "created_by")

    general = @organization.channels.find_by!(name: "General")
    get api_v1_channel_path(general), as: :json
    assert_equal true, response.parsed_body.dig("channel", "general")
  end

  test "create accepts a description" do
    post api_v1_channels_path, params: { channel: { name: "launch", description: "  Launch day  " } }, as: :json
    assert_response :success
    channel = Channel.find(response.parsed_body.dig("channel", "id"))
    @created_objects << channel
    assert_equal "Launch day", channel.description
    assert_equal "Launch day", response.parsed_body.dig("channel", "description")
  end

  test "a member sets, changes and clears a public channel's topic, and it broadcasts" do
    channel = Channel.create!(name: "release-planning", organization: @organization, created_by: @user2)
    @created_objects << channel
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)

    set_topic(channel, "Shipping the next release")
    assert_response :success
    assert_equal "Shipping the next release", response.parsed_body.dig("channel", "description")
    assert_equal "Shipping the next release", channel.reload.description

    payloads = channel_updated_broadcasts_for(@user2)
    assert_equal 1, payloads.size
    assert_equal "Shipping the next release", payloads.first["channel_description"]
    assert_equal "release-planning", payloads.first["channel_name"]

    set_topic(channel, "")
    assert_response :success
    assert_nil channel.reload.description
    assert_equal 2, channel_updated_broadcasts_for(@user2).size
  end

  test "the General channel can have a topic" do
    general = @organization.channels.find_by!(name: "General")
    ChannelMembership.find_or_create_by!(user: @user2, channel: general)
    log_in_as(@user2)

    set_topic(general, "Everyone is here")
    assert_response :success
    assert_equal "Everyone is here", general.reload.description
  end

  test "a topic over 250 characters is refused" do
    channel = create_channel("release-planning")
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)

    set_topic(channel, "a" * 251)
    assert_response :unprocessable_entity
    assert_nil channel.reload.description
    assert_empty channel_updated_broadcasts_for(@user)
  end

  test "private channel topics follow the rename rule and DMs have none" do
    channel = Channel.create!(name: "secret-plans", kind: :private_channel, organization: @organization, created_by: @user)
    @created_objects << channel
    @created_objects << ChannelMembership.create!(user: @user, channel: channel)

    # A non-member doesn't learn the channel exists
    log_in_as(@user2)
    set_topic(channel, "Not mine to set")
    assert_response :not_found

    # A member who neither created it nor owns the organization
    @created_objects << ChannelMembership.create!(user: @user2, channel: channel)
    set_topic(channel, "Not mine to set")
    assert_response :forbidden
    assert_nil channel.reload.description
    get api_v1_channel_path(channel), as: :json
    assert_equal false, response.parsed_body.dig("channel", "can_edit_description")

    log_in_as(@user)
    set_topic(channel, "Ours")
    assert_response :success
    assert_equal "Ours", channel.reload.description

    dm = Channel.find_or_create_dm([ @user.id, @user2.id ], @organization)
    @created_objects << dm
    set_topic(dm, "A DM topic")
    assert_response :forbidden
    assert_nil dm.reload.description
  end
end
