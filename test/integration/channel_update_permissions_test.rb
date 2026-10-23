require "test_helper"

# PCORE-108: PATCH /api/v1/channels/:id adds members and renames. DMs can't be
# changed that way at all, private channels only by an organization owner or
# the channel creator, public channels by any member.
class ChannelUpdatePermissionsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("update-perms-owner@example.com", "Org Owner")
    @olive = create_user("update-perms-olive@example.com", "Olive")
    @bruno = create_user("update-perms-bruno@example.com", "Bruno")
    @carla = create_user("update-perms-carla@example.com", "Carla")
    @organization = create_organization("Update Perms Org")
    [ @olive, @bruno, @carla ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end

    @dm = Channel.find_or_create_dm([ @olive.id, @bruno.id ], @organization)
    Message.create!(user: @olive, channel: @dm, content: "<div>secret between us</div>")
    @group_dm = Channel.find_or_create_dm([ @olive.id, @bruno.id, @user.id ], @organization)

    @private_channel = Channel.create!(name: "olive-private", kind: :private_channel,
      organization: @organization, created_by: @olive)
    ChannelMembership.create!(user: @olive, channel: @private_channel)
    ChannelMembership.create!(user: @bruno, channel: @private_channel)
    ChannelMembership.create!(user: @user, channel: @private_channel)

    @public_channel = Channel.create!(name: "olive-public", kind: :public_channel,
      organization: @organization, created_by: @olive)
    ChannelMembership.create!(user: @olive, channel: @public_channel)
    ChannelMembership.create!(user: @bruno, channel: @public_channel)
  end

  def add_carla(channel)
    patch "/api/v1/channels/#{channel.id}", params: { member_ids: [ @carla.id ] }, as: :json
  end

  def rename(channel, name)
    patch "/api/v1/channels/#{channel.id}", params: { channel: { name: name } }, as: :json
  end

  test "a DM member can't add someone to a 1:1 DM, and the newcomer can't read it" do
    log_in_as @bruno
    add_carla(@dm)

    assert_response :forbidden
    assert_not @carla.channel_memberships.exists?(channel: @dm)

    log_in_as @carla
    get "/api/v1/channels/#{@dm.id}/messages", as: :json
    assert_response :not_found
    assert_not_includes response.body, "secret"
  end

  test "no one can add members to or rename a DM or group DM, not even an organization owner" do
    [ @dm, @group_dm ].each do |channel|
      [ @olive, @bruno, @user ].each do |user|
        next unless channel.users.include?(user)

        log_in_as user
        add_carla(channel)
        assert_response :forbidden
        assert_not @carla.channel_memberships.exists?(channel: channel)

        rename(channel, "renamed")
        assert_response :forbidden
        assert_not_equal "renamed", channel.reload.name
      end
    end
  end

  test "a plain member of a private channel can't add people or rename it" do
    log_in_as @bruno

    add_carla(@private_channel)
    assert_response :forbidden
    assert_not @carla.channel_memberships.exists?(channel: @private_channel)

    rename(@private_channel, "bruno-was-here")
    assert_response :forbidden
    assert_equal "olive-private", @private_channel.reload.name
  end

  test "a refused request changes nothing, even when it sends both members and a name" do
    log_in_as @bruno
    patch "/api/v1/channels/#{@private_channel.id}",
      params: { member_ids: [ @carla.id ], channel: { name: "both" } }, as: :json

    assert_response :forbidden
    assert_not @carla.channel_memberships.exists?(channel: @private_channel)
    assert_equal "olive-private", @private_channel.reload.name
  end

  test "the creator of a private channel can add people and rename it" do
    log_in_as @olive

    add_carla(@private_channel)
    assert_response :success
    assert @carla.channel_memberships.exists?(channel: @private_channel)

    rename(@private_channel, "olive-renamed")
    assert_response :success
    assert_equal "olive-renamed", @private_channel.reload.name
  end

  test "an organization owner in a private channel can add people and rename it" do
    log_in_as @user

    add_carla(@private_channel)
    assert_response :success
    assert @carla.channel_memberships.exists?(channel: @private_channel)

    rename(@private_channel, "owner-renamed")
    assert_response :success
    assert_equal "owner-renamed", @private_channel.reload.name
  end

  test "any member of a public channel can add people and rename it" do
    log_in_as @bruno

    add_carla(@public_channel)
    assert_response :success
    assert @carla.channel_memberships.exists?(channel: @public_channel)

    rename(@public_channel, "bruno-public")
    assert_response :success
    assert_equal "bruno-public", @public_channel.reload.name
  end

  # PCORE-110: the channel header hides "Add people" using this flag
  test "GET /channels/:id reports can_add_members matching what PATCH allows" do
    expectations = {
      [ @bruno, @public_channel ] => true,
      [ @bruno, @private_channel ] => false,
      [ @olive, @private_channel ] => true,
      [ @user, @private_channel ] => true,
      [ @bruno, @dm ] => false,
      [ @user, @group_dm ] => false
    }

    expectations.each do |(user, channel), expected|
      log_in_as user
      get "/api/v1/channels/#{channel.id}", as: :json
      assert_response :success
      assert_equal expected, response.parsed_body.dig("channel", "can_add_members"),
        "#{user.name} in #{channel.name}"
    end
  end

  test "the post-create Add People flow still works for a new private channel" do
    log_in_as @bruno
    post api_v1_channels_path, params: { channel: { name: "bruno-new", private: "1" } }, as: :json
    assert_response :success
    channel = Channel.find(response.parsed_body.dig("channel", "id"))
    assert channel.private_channel?

    add_carla(channel)
    assert_response :success
    assert @carla.channel_memberships.exists?(channel: channel)
  end
end
