require "test_helper"

# DMs can't be deleted or archived through the channel endpoints
# (PCORE-854): not by an organization owner in them, not by whoever started
# them, not a self-DM. A DM's way out is Close conversation. Channels still
# can be.
class ChannelDeleteDmTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("delete-dm-owner@example.com", "Olive Owner")
    @bruno = create_user("delete-dm-bruno@example.com", "Bruno Member")
    @carla = create_user("delete-dm-carla@example.com", "Carla Member")
    @organization = create_organization("Delete DM Org")
    [ @bruno, @carla ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end

    @dm = Channel.find_or_create_dm([ @user.id, @bruno.id ], @organization)
    @group_dm = Channel.find_or_create_dm([ @user.id, @bruno.id, @carla.id ], @organization)
    @self_dm = Channel.find_or_create_dm([ @user.id ], @organization)
    # Whoever started a DM is no different
    @bruno_dm = Channel.find_or_create_dm([ @bruno.id, @carla.id ], @organization)
    @bruno_dm.update_column(:created_by_id, @bruno.id)
  end

  test "an organization owner can't delete or archive a DM, a group DM or their self-DM" do
    log_in_as @user
    [ @dm, @group_dm, @self_dm ].each do |dm|
      delete api_v1_channel_path(dm), as: :json
      assert_response :forbidden, "delete #{dm.id}"

      patch archive_api_v1_channel_path(dm), as: :json
      assert_response :forbidden, "archive #{dm.id}"

      dm.reload
      assert_nil dm.deleted_at
      assert_nil dm.archived_at
    end
  end

  test "a DM's creator can't delete or archive it" do
    log_in_as @bruno
    delete api_v1_channel_path(@bruno_dm), as: :json
    assert_response :forbidden
    patch archive_api_v1_channel_path(@bruno_dm), as: :json
    assert_response :forbidden

    assert_nil @bruno_dm.reload.deleted_at
    assert_nil @bruno_dm.archived_at
  end

  test "a revoked bot's archived DM stays archived" do
    @dm.update!(archived_at: Time.current)
    log_in_as @user
    patch unarchive_api_v1_channel_path(@dm), as: :json
    assert_response :forbidden
    assert @dm.reload.archived_at
  end

  test "the owner can still delete a channel" do
    channel = create_channel("delete-dm-room")
    log_in_as @user
    delete api_v1_channel_path(channel), as: :json
    assert_response :success
    assert channel.reload.deleted_at
  end

  test "can_be_deleted_by? and can_be_archived_by? are false for DMs" do
    [ @dm, @group_dm, @self_dm ].each do |dm|
      assert_not dm.can_be_deleted_by?(@user)
      assert_not dm.can_be_archived_by?(@user)
    end
    assert_not @bruno_dm.can_be_deleted_by?(@bruno)
    assert_not @bruno_dm.can_be_archived_by?(@bruno)
  end
end
