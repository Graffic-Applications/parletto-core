require "test_helper"
require "minitest/mock"

# Channel details' "Show when people join or leave" (PCORE-825), Slack's
# per-channel toggle: with a channel's join_leave_messages_enabled off,
# joining or leaving it posts no "Bo joined" or "Bo left" line, while the
# other system lines (renamed, description, removed, pinned) still post. On
# by default. Organization owners and the channel's creator set it.
class ChannelJoinLeaveMessagesSettingTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  setup do
    @created_objects = []
    @user = create_user("joinleave-owner@example.com", "Owner Olga")
    @organization = create_organization("Join Leave Org")
    @design = create_channel("design")
    ChannelMembership.create!(user: @user, channel: @design)
    @bo = create_user("joinleave-bo@example.com", "Bo")
    OrganizationMembership.create!(user: @bo, organization: @organization, role: "member")
    @cy = create_user("joinleave-cy@example.com", "Cy")
    OrganizationMembership.create!(user: @cy, organization: @organization, role: "member")
  end

  def sign_in(user)
    log_in_as user
    session[:current_organization_id] = @organization.id
  end

  def lines(kind)
    @design.messages.where(kind: kind)
  end

  def set_join_leave(enabled, channel: @design)
    patch "/api/v1/channels/#{channel.id}", params: { channel: { join_leave_messages_enabled: enabled } }, as: :json
  end

  test "a new channel shows join and leave lines, and its JSON says so" do
    assert @design.join_leave_messages_enabled?

    sign_in @user
    get "/api/v1/channels/#{@design.id}", as: :json

    assert_response :success
    assert_equal true, response.parsed_body.dig("channel", "join_leave_messages_enabled")
    assert_equal true, response.parsed_body.dig("channel", "can_set_join_leave_messages")
  end

  test "with it off, joining, being added and leaving post no line" do
    @design.update!(join_leave_messages_enabled: false)

    sign_in @bo
    assert_no_difference -> { lines(Message::SYSTEM_JOIN_KIND).count } do
      post "/api/v1/channels/#{@design.id}/join", as: :json
    end
    assert_response :success
    assert @design.channel_memberships.exists?(user: @bo)

    assert_no_difference -> { lines(Message::SYSTEM_LEAVE_KIND).count } do
      delete "/api/v1/channels/#{@design.id}/leave", as: :json
    end
    assert_response :success

    sign_in @user
    assert_no_difference -> { lines(Message::SYSTEM_JOIN_KIND).count } do
      patch "/api/v1/channels/#{@design.id}", params: { member_ids: [ @cy.id ] }, as: :json
    end
    assert_response :success
    assert @design.channel_memberships.exists?(user: @cy)
    assert_equal 0, JoinMessages.post(user: @bo, channels: [ @design ]).size
  end

  test "with it off, renames, descriptions, removals and pins still post their lines" do
    @design.update!(join_leave_messages_enabled: false)
    ChannelMembership.create!(user: @bo, channel: @design)
    sign_in @user

    patch "/api/v1/channels/#{@design.id}", params: { channel: { name: "product", description: "Roadmap" } }, as: :json
    assert_response :success
    assert_equal 1, lines(Message::SYSTEM_RENAME_KIND).count
    assert_equal 1, lines(Message::SYSTEM_DESCRIPTION_KIND).count

    assert ChannelEventMessages.removed(user: @user, channel: @design, removed_user: @bo)
    assert ChannelEventMessages.pinned(user: @user, channel: @design)
  end

  test "turned back on, the lines post again" do
    @design.update!(join_leave_messages_enabled: false)
    sign_in @user
    set_join_leave(true)
    assert_response :success

    sign_in @bo
    assert_difference -> { lines(Message::SYSTEM_JOIN_KIND).count }, 1 do
      post "/api/v1/channels/#{@design.id}/join", as: :json
    end
  end

  test "an owner turns it off: it is saved, logged and broadcast to the channel's members" do
    ChannelMembership.create!(user: @bo, channel: @design)
    sign_in @user

    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] if payload[:type] == "channel_updated" }
    assert_difference -> { AuditEvent.where(action: "channel_updated").count }, 1 do
      NotificationBroadcaster.stub(:deliver, recorder) { perform_enqueued_jobs { set_join_leave(false) } }
    end

    assert_response :success
    assert_equal false, response.parsed_body.dig("channel", "join_leave_messages_enabled")
    assert_not @design.reload.join_leave_messages_enabled?
    assert_equal({ "join_leave_messages_enabled" => [ true, false ] },
      AuditEvent.where(action: "channel_updated").last.metadata["changes"])
    assert_includes deliveries.map(&:first), @bo.id
    assert deliveries.all? { |_, payload| payload[:join_leave_messages_enabled] == false }
    # A settings change isn't a channel event line
    assert_equal 0, @design.messages.count
  end

  test "the channel's creator may set it, even when not an owner" do
    @design.update!(created_by: @bo)
    ChannelMembership.create!(user: @bo, channel: @design)
    sign_in @bo

    set_join_leave(false)

    assert_response :success
    assert_not @design.reload.join_leave_messages_enabled?
  end

  test "another member, a guest or anyone in a DM can't, and nothing changes" do
    ChannelMembership.create!(user: @bo, channel: @design)
    sign_in @bo
    set_join_leave(false)
    assert_response :forbidden
    get "/api/v1/channels/#{@design.id}", as: :json
    assert_equal false, response.parsed_body.dig("channel", "can_set_join_leave_messages")

    guest = create_user("joinleave-guest@example.com", "Gus")
    OrganizationMembership.create!(user: guest, organization: @organization, role: "guest")
    ChannelMembership.create!(user: guest, channel: @design)
    @design.update!(created_by: guest)
    sign_in guest
    set_join_leave(false)
    assert_response :forbidden

    assert @design.reload.join_leave_messages_enabled?

    dm = Channel.find_or_create_dm([ @user.id, @bo.id ], @organization)
    sign_in @user
    set_join_leave(false, channel: dm)
    assert_response :forbidden
    assert dm.reload.join_leave_messages_enabled?
  end

  test "a bot can't set it" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Join bot")
    bot.save!
    bot.user.ensure_membership_in(@design)

    patch "/api/v1/channels/#{@design.id}", params: { channel: { join_leave_messages_enabled: false } },
      headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json

    assert_response :forbidden
    assert @design.reload.join_leave_messages_enabled?
  end
end
