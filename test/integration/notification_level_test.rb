require "test_helper"
require "minitest/mock"

# Each member picks a notification level per channel: "all"
# (default), "mentions", "nothing" or "muted". "mentions" and "nothing" keep
# the unread badge and leave desktop notifications to the client, which
# skips plain messages (and, on "nothing", mentions too), so the level
# travels with every new_message and mention payload.
class NotificationLevelTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("level-sender@example.com", "Level Sender")
    @organization = create_organization("Level Org")
    @channel = create_channel("level-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)

    @everyone, @mentions_only, @muted = %w[all mentions muted].map do |level|
      user = create_user("level-#{level}@example.com", "Level #{level.capitalize}")
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
      ChannelMembership.find_or_create_by!(user: user, channel: @channel).update!(notification_level: level)
      user
    end
    log_in_as @user
  end

  def membership(user = @user)
    ChannelMembership.find_by!(user: user, channel: @channel)
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def post_message(content)
    record_deliveries do
      MessageCreationService.create(params: { content: content }, user: @user,
        channel: @channel, organization: @organization.reload)
    end
  end

  test "sets the level and reports it with the channel" do
    patch "/api/v1/channels/#{@channel.id}/notification_level", params: { level: "mentions" }, as: :json
    assert_response :success
    assert_equal({ "success" => true, "notification_level" => "mentions", "muted" => false }, response.parsed_body)
    assert_equal "mentions", membership.reload.notification_level

    get "/api/v1/channels/#{@channel.id}", as: :json
    assert_equal "mentions", response.parsed_body.dig("channel", "membership", "notification_level")
    assert_equal false, response.parsed_body.dig("channel", "membership", "muted")

    patch "/api/v1/channels/#{@channel.id}/notification_level", params: { level: "muted" }, as: :json
    assert_equal true, response.parsed_body["muted"]
    assert membership.reload.muted

    patch "/api/v1/channels/#{@channel.id}/notification_level", params: { level: "nothing" }, as: :json
    assert_equal({ "success" => true, "notification_level" => "nothing", "muted" => false }, response.parsed_body)
  end

  test "nothing keeps the unread badge and still sends mentions with its level for the client to skip" do
    nothing = create_user("level-nothing@example.com", "Level Nothing")
    OrganizationMembership.create!(user: nothing, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: nothing, channel: @channel).update!(notification_level: "nothing")

    deliveries = post_message("<div>@channel heads up</div>")
    payload = deliveries.find { |id, p| id == nothing.id && p[:type] == "mention" }&.last

    assert_equal "nothing", payload[:notification_level]
    assert_equal 1, membership(nothing).unread_count
    assert_equal 1, nothing.unread_counts_for_channels[@channel.id]
  end

  test "the sidebar's channel and DM lists say which the user muted (PCORE-841)" do
    dm = Channel.find_or_create_dm([ @user.id, @everyone.id ], @organization)
    muted = ->(path) do
      get path, as: :json
      assert_response :success
      response.parsed_body["channels"].to_h { |c| [ c["id"], c["muted"] ] }
    end

    assert_equal false, muted.("/api/v1/channels")[@channel.id]
    assert_equal false, muted.("/api/v1/channels/direct_messages")[dm.id]

    membership.update!(notification_level: "muted")
    ChannelMembership.find_by!(user: @user, channel: dm).update!(notification_level: "muted")

    assert_equal true, muted.("/api/v1/channels")[@channel.id]
    assert_equal true, muted.("/api/v1/channels/direct_messages")[dm.id]
    # Only mentions isn't the mute
    membership.update!(notification_level: "mentions")
    assert_equal false, muted.("/api/v1/channels")[@channel.id]
    # Another member's mute isn't the user's
    assert ChannelMembership.find_by!(user: @muted, channel: @channel).muted?
    get "/api/v1/channels/#{@channel.id}", as: :json
    assert_equal false, response.parsed_body.dig("channel", "muted")
  end

  test "rejects an unknown level and a channel the user is not in" do
    patch "/api/v1/channels/#{@channel.id}/notification_level", params: { level: "loud" }, as: :json
    assert_response :unprocessable_entity
    assert_equal "all", membership.reload.notification_level

    membership.destroy
    patch "/api/v1/channels/#{@channel.id}/notification_level", params: { level: "muted" }, as: :json
    assert_response :forbidden
  end

  test "toggle mute still switches between muted and all messages" do
    membership.update!(notification_level: "mentions")

    patch "/api/v1/channels/#{@channel.id}/toggle_mute", as: :json
    assert_equal "muted", membership.reload.notification_level

    patch "/api/v1/channels/#{@channel.id}/toggle_mute", as: :json
    assert_equal "all", membership.reload.notification_level
  end

  test "a plain message carries each recipient's level, and muted members get none" do
    deliveries = post_message("<div>Plain update</div>")
    payloads = deliveries.select { |_, p| %w[new_message mention].include?(p[:type]) }.to_h

    assert_equal "new_message", payloads[@everyone.id][:type]
    assert_equal "all", payloads[@everyone.id][:notification_level]
    assert_equal "new_message", payloads[@mentions_only.id][:type]
    assert_equal "mentions", payloads[@mentions_only.id][:notification_level]
    assert_not payloads.key?(@muted.id)
  end

  test "@channel reaches only mentions members as a mention, never muted ones" do
    deliveries = post_message("<div>@channel heads up</div>")
    payloads = deliveries.select { |_, p| %w[new_message mention].include?(p[:type]) }.to_h

    assert_equal "mention", payloads[@mentions_only.id][:type]
    assert_equal "mention", payloads[@everyone.id][:type]
    assert_not payloads.key?(@muted.id)
  end

  test "a group mention reaches only mentions members as a mention, never muted ones" do
    group = UserGroup.create!(organization: @organization, handle: "levelers", name: "Levelers")
    group.member_ids = [ @mentions_only.id, @muted.id ]
    @created_objects << group

    deliveries = post_message("<div>@levelers please look</div>")
    payloads = deliveries.select { |_, p| %w[new_message mention].include?(p[:type]) }.to_h

    assert_equal "mention", payloads[@mentions_only.id][:type]
    assert_equal "new_message", payloads[@everyone.id][:type]
    assert_not payloads.key?(@muted.id)
  end

  test "only mentions keeps the unread badge, muted does not" do
    post_message("<div>Counted</div>")

    assert_equal 1, membership(@mentions_only).unread_count
    assert_equal 1, @mentions_only.unread_counts_for_channels[@channel.id]
    assert_nil @muted.unread_counts_for_channels[@channel.id]
  end
end
