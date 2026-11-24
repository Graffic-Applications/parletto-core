require "test_helper"
require "minitest/mock"

# "Remove from channel", as in Slack (PCORE-532): an organization owner or
# the channel's creator takes someone else out with
# DELETE /api/v1/channels/:id/members/:user_id. The people still in it see
# "Ada removed Bo from #x" (when join_messages_enabled is on), and the
# removed person's sidebar drops the channel.
class ChannelRemoveMemberTest < ActionDispatch::IntegrationTest
  setup do
    @created_objects = []
    @user = create_user("remove-ada@example.com", "Ada")
    @organization = create_organization("Remove Org")
    @design = Channel.create!(name: "design", organization: @organization, created_by: @user, kind: :private_channel)
    ChannelMembership.create!(user: @user, channel: @design)
    @bo = create_user("remove-bo@example.com", "Bo")
    OrganizationMembership.create!(user: @bo, organization: @organization, role: "member")
    ChannelMembership.create!(user: @bo, channel: @design)
    @cy = create_user("remove-cy@example.com", "Cy")
    OrganizationMembership.create!(user: @cy, organization: @organization, role: "member")
    ChannelMembership.create!(user: @cy, channel: @design)
  end

  def sign_in(user)
    log_in_as user
    session[:current_organization_id] = @organization.id
  end

  def remove(channel, user)
    delete "/api/v1/channels/#{channel.id}/members/#{user.id}", as: :json
  end

  def remove_lines(channel = @design)
    channel.messages.where(kind: Message::SYSTEM_REMOVE_KIND)
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  test "an owner removes a member: membership gone, audited, one line, and the removed person told" do
    sign_in @user

    deliveries = record_deliveries do
      assert_difference -> { AuditEvent.where(action: "channel_member_removed").count }, 1 do
        remove(@design, @bo)
      end
    end

    assert_response :success
    assert_not @design.channel_memberships.exists?(user: @bo)
    event = AuditEvent.where(action: "channel_member_removed").last
    assert_equal @user, event.actor
    assert_equal({ "channel_name" => "design", "user_name" => "Bo", "user_id" => @bo.id, "self" => false }, event.metadata)

    line = remove_lines.sole
    assert_equal "Ada removed Bo from #design", line.plain_text
    assert_equal @user, line.user
    assert line.system?

    bo_types = deliveries.select { |user_id, _| user_id == @bo.id }.map { |_, payload| payload[:type] }
    assert_equal [ "channel_removed" ], bo_types
    removed = deliveries.find { |user_id, payload| user_id == @bo.id && payload[:type] == "channel_removed" }.last
    assert_equal @design.id, removed[:channel_id]
    cy_types = deliveries.select { |user_id, _| user_id == @cy.id }.map { |_, payload| payload[:type] }
    assert_includes cy_types, "system_message"
    assert_includes cy_types, "channel_members_changed"

    sign_in @bo
    get "/api/v1/channels", as: :json
    assert_not_includes response.parsed_body["channels"].map { |c| c["id"] }, @design.id
    get "/api/v1/channels/#{@design.id}", as: :json
    assert_response :not_found
  end

  test "with the toggle off the member is removed and no line is posted" do
    @organization.update!(join_messages_enabled: false)
    sign_in @user

    remove(@design, @bo)

    assert_response :success
    assert_not @design.channel_memberships.exists?(user: @bo)
    assert_empty remove_lines
  end

  test "the channel's creator who isn't an owner may remove someone" do
    channel = Channel.create!(name: "bo-made", organization: @organization, created_by: @bo, kind: :public_channel)
    ChannelMembership.create!(user: @bo, channel: channel)
    ChannelMembership.create!(user: @cy, channel: channel)
    sign_in @bo

    remove(channel, @cy)

    assert_response :success
    assert_not channel.channel_memberships.exists?(user: @cy)
    assert_equal "Bo removed Cy from #bo-made", remove_lines(channel).sole.plain_text
  end

  test "a member who is neither owner nor creator gets 403, in a public channel too" do
    public_channel = create_channel("open")
    [ @bo, @cy ].each { |user| ChannelMembership.create!(user: user, channel: public_channel) }
    sign_in @bo

    remove(@design, @cy)
    assert_response :forbidden
    remove(public_channel, @cy)
    assert_response :forbidden

    assert @design.channel_memberships.exists?(user: @cy)
    assert public_channel.channel_memberships.exists?(user: @cy)
    assert_empty remove_lines
    assert_empty remove_lines(public_channel)
  end

  test "nobody is removed from General" do
    general = @organization.channels.find_by!(name: "General")
    ChannelMembership.find_or_create_by!(user: @user, channel: general)
    ChannelMembership.find_or_create_by!(user: @bo, channel: general)
    sign_in @user

    remove(general, @bo)

    assert_response :unprocessable_entity
    assert general.channel_memberships.exists?(user: @bo)
    assert_empty remove_lines(general)
  end

  test "nobody is removed from a DM" do
    dm = Channel.find_or_create_dm([ @user.id, @bo.id, @cy.id ], @organization)
    sign_in @user

    remove(dm, @bo)

    assert_response :unprocessable_entity
    assert dm.channel_memberships.exists?(user: @bo)
  end

  test "an archived channel refuses it" do
    @design.update!(archived_at: Time.current)
    sign_in @user

    remove(@design, @bo)

    assert_response :unprocessable_entity
    assert @design.channel_memberships.exists?(user: @bo)
  end

  test "removing yourself is refused: that is leaving" do
    sign_in @user

    remove(@design, @user)

    assert_response :unprocessable_entity
    assert @design.channel_memberships.exists?(user: @user)
    assert_empty remove_lines
  end

  test "someone not in the channel is a 422" do
    dee = create_user("remove-dee@example.com", "Dee")
    OrganizationMembership.create!(user: dee, organization: @organization, role: "member")
    sign_in @user

    remove(@design, dee)

    assert_response :unprocessable_entity
    assert_empty remove_lines
  end

  test "an unknown channel, or one in another organization, is a 404" do
    other = Organization.create!(name: "Elsewhere")
    @created_objects << other
    sign_in @user

    delete "/api/v1/channels/0/members/#{@bo.id}", as: :json
    assert_response :not_found
    remove(other.channels.find_by!(name: "General"), @bo)
    assert_response :not_found
  end

  test "the channel payload says who may remove members" do
    sign_in @user
    get "/api/v1/channels/#{@design.id}", as: :json
    assert_equal true, response.parsed_body.dig("channel", "can_remove_members")

    sign_in @bo
    get "/api/v1/channels/#{@design.id}", as: :json
    assert_equal false, response.parsed_body.dig("channel", "can_remove_members")
  end
end
