require "test_helper"

# PCORE-374: a bot joins a public channel of its organization with the
# endpoint people use, under the same rules: private channels and DMs need an
# invite (403), deleted and other organizations' channels are a 404. Like a
# person's join, there is no system message or audit event; the channel then
# shows up in the bot's list and event feed. Unlike a person, a bot can't
# join an archived channel, which it could neither list nor leave.
class BotChannelJoinTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("bot-join-owner@example.com", "Olive Owner")
    @member = create_user("bot-join-member@example.com", "Mia Member")
    @organization = create_organization("Bot Join Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("project-x")
    [ @user, @member ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Project bot")
    @bot.save!
    @start = @channel.messages.create!(user: @member, content: "<div>Kickoff</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  def join(channel = @channel, headers: {})
    post "/api/v1/channels/#{channel.id}/join", headers: auth.merge(headers), as: :json
  end

  def bot_channel_ids
    get "/api/v1/channels", headers: auth, as: :json
    response.parsed_body["channels"].map { |c| c["id"] }
  end

  def feed_channel_ids
    get "/api/v1/bot/events", params: { after_id: @start.id }, headers: auth, as: :json
    assert_response :success
    response.parsed_body["events"].map { |e| e["channel_id"] }
  end

  def member?(channel)
    channel.channel_memberships.exists?(user: @bot.user)
  end

  NOT_FOUND = { "success" => false, "errors" => [ "Resource not found" ] }.freeze
  DENIED = { "success" => false, "errors" => [ "Permission denied" ] }.freeze

  test "a bot joins a public channel: in its list, its feed and the members list" do
    assert_not_includes bot_channel_ids, @channel.id

    assert_no_difference [ "Message.count", "AuditEvent.count" ] do
      join
    end

    assert_response :success
    assert_equal({ "success" => true, "redirect_url" => "/channels/#{@channel.id}" }, response.parsed_body)
    assert member?(@channel)

    @channel.messages.create!(user: @member, content: "<div>Welcome</div>")
    assert_includes bot_channel_ids, @channel.id
    assert_includes feed_channel_ids, @channel.id

    get "/api/v1/channels/#{@channel.id}", headers: auth, as: :json
    assert_response :success

    log_in_as @member
    get "/api/v1/channels/#{@channel.id}/members", as: :json
    assert_includes response.body, "Project bot"
  end

  test "a bot hears of its join from its event feed, not a new_channel broadcast" do
    join

    assert_response :success
    assert_empty broadcasts(NotificationsChannel.broadcasting_for(@bot.user))
  end

  test "joining a channel the bot is already in is a success, as for people" do
    @bot.user.ensure_membership_in(@channel)

    assert_no_difference -> { ChannelMembership.count } do
      join
    end

    assert_response :success
    assert_equal true, response.parsed_body["success"]
  end

  test "a private channel and a DM the bot isn't in are a 403, as for people" do
    secret = Channel.create!(name: "join-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << secret
    ChannelMembership.create!(user: @user, channel: secret)
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    [ @user, @member ].each { |user| user.ensure_membership_in(dm) }

    [ secret, dm ].each do |channel|
      join(channel)
      assert_response :forbidden
      assert_equal DENIED, response.parsed_body
      assert_not member?(channel)
    end
  end

  test "an archived public channel is a 403 for a bot" do
    @channel.update!(archived_at: Time.current)

    join

    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "Channel is archived" ] }, response.parsed_body)
    assert_not member?(@channel)
  end

  test "a deleted channel, another organization's and a missing one are a 404" do
    deleted = create_channel("join-deleted")
    deleted.update!(deleted_at: Time.current)
    stranger = create_user("bot-join-stranger@example.com", "Sam Stranger")
    other_org = Organization.create!(name: "Other Join Org")
    @created_objects << other_org
    theirs = Channel.create!(name: "theirs", organization: other_org, created_by: stranger)
    @created_objects << theirs

    [ deleted, theirs ].each do |channel|
      join(channel)
      assert_response :not_found
      assert_equal NOT_FOUND, response.parsed_body
      assert_not member?(channel)
    end

    post "/api/v1/channels/0/join", headers: auth, as: :json
    assert_response :not_found
    assert_equal NOT_FOUND, response.parsed_body
  end

  test "joining counts as a write" do
    join

    assert_response :success
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "an Idempotency-Key isn't stored for a join, which is safe to repeat as it is" do
    join(headers: { "Idempotency-Key" => "join-1" })
    assert_response :success
    assert member?(@channel)

    @bot.user.channel_memberships.find_by(channel: @channel).destroy!
    join(headers: { "Idempotency-Key" => "join-1" })
    assert_response :success
    assert member?(@channel)
  end
end
