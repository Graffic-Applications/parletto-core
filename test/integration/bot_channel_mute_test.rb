require "test_helper"

# PCORE-378: with a bot token, PATCH /api/v1/channels/:id/toggle_mute and
# /notification_level change the bot's own ChannelMembership in a channel or
# DM it is in, as they do for a member, so an agent quiets a busy channel it
# only reads. Muted, a plain message no longer bumps the bot's badge nor
# lists the channel on GET /api/v1/unreads, but an @mention is still on
# GET /api/v1/mentions; the channel list and GET /api/v1/channels/:id show
# the bot's level.
class BotChannelMuteTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-chmute-owner@example.com", "Chmute Owner")
    @organization = create_organization("Bot Channel Mute Org")
    @member = create_user("bot-chmute-member@example.com", "Chmute Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-chmute-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Chmute bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def toggle_mute(channel = @channel)
    patch "/api/v1/channels/#{channel.id}/toggle_mute", headers: auth, as: :json
  end

  def set_level(level, channel = @channel)
    patch "/api/v1/channels/#{channel.id}/notification_level", params: { level: level }, headers: auth, as: :json
  end

  def bot_membership(channel = @channel)
    @bot.user.channel_memberships.find_by!(channel: channel)
  end

  def post_in(channel, content, user: @member)
    MessageCreationService.create(params: { content: content }, user: user, channel: channel,
      organization: @organization).tap { |message| assert message.persisted?, message.errors.full_messages.inspect }
  end

  def unread_channel_ids
    get "/api/v1/unreads", headers: auth, as: :json
    assert_response :success
    response.parsed_body["groups"].map { |group| group["id"] }
  end

  test "a bot mutes and unmutes a channel: plain messages stop and start counting" do
    toggle_mute
    assert_response :success
    assert_equal({ "success" => true, "muted" => true, "notification_level" => "muted" }, response.parsed_body)
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert bot_membership.muted?

    post_in(@channel, "<div>Busy chatter</div>")
    assert_equal 0, bot_membership.unread_count
    assert_not_includes unread_channel_ids, @channel.id

    toggle_mute
    assert_response :success
    assert_equal({ "success" => true, "muted" => false, "notification_level" => "all" }, response.parsed_body)

    post_in(@channel, "<div>Back to it</div>")
    assert_equal 1, bot_membership.unread_count
    assert_includes unread_channel_ids, @channel.id
  end

  test "a muted channel still lists an @mention of the bot, as for people" do
    toggle_mute
    message = post_in(@channel, "<div><span class=\"mention\">@Chmute bot</span> please look</div>")

    get "/api/v1/mentions", headers: auth, as: :json
    assert_response :success
    assert_equal [ message.id ], response.parsed_body["mentions"].map { |mention| mention["message_id"] }
  end

  test "a bot sets each notification level, and reads it back on its channel list and the channel" do
    ChannelMembership::NOTIFICATION_LEVELS.each do |level|
      set_level(level)
      assert_response :success
      assert_equal({ "success" => true, "notification_level" => level, "muted" => level == "muted" }, response.parsed_body)
      assert_equal level, bot_membership.reload.notification_level

      get "/api/v1/channels", headers: auth, as: :json
      listed = response.parsed_body["channels"].find { |channel| channel["id"] == @channel.id }
      assert_equal level, listed.dig("membership", "notification_level")
      assert_equal level == "muted", listed.dig("membership", "muted")

      get "/api/v1/channels/#{@channel.id}", headers: auth, as: :json
      assert_equal level, response.parsed_body.dig("channel", "membership", "notification_level")
    end
  end

  test "mentions keeps the badge, as for people" do
    set_level("mentions")
    post_in(@channel, "<div>Plain update</div>")
    assert_equal 1, bot_membership.unread_count
    assert_includes unread_channel_ids, @channel.id
  end

  test "an unknown level is a 422 that changes nothing" do
    set_level("loud")
    assert_response :unprocessable_entity
    assert_equal({ "success" => false, "errors" => [ "Unknown notification level" ] }, response.parsed_body)
    assert_equal "all", bot_membership.reload.notification_level

    patch "/api/v1/channels/#{@channel.id}/notification_level", headers: auth, as: :json
    assert_response :unprocessable_entity
  end

  test "only the bot's own membership changes" do
    toggle_mute
    set_level("mentions")
    assert_equal [ "all" ], @channel.channel_memberships.where.not(user: @bot.user).distinct.pluck(:notification_level)

    post_in(@channel, "<div>For the people</div>", user: @user)
    assert_equal 1, @member.channel_memberships.find_by!(channel: @channel).unread_count
  end

  test "a bot mutes a DM it is in" do
    dm = Channel.find_or_create_dm([ @user.id, @bot.user_id ], @organization)

    toggle_mute(dm)
    assert_response :success
    assert bot_membership(dm).muted?
    assert_not @user.channel_memberships.find_by!(channel: dm).muted?

    set_level("mentions", dm)
    assert_response :success
    assert_equal "mentions", bot_membership(dm).reload.notification_level
  end

  test "a channel the bot isn't in, a missing or an archived one is a 404" do
    outside = create_channel("bot-chmute-outside")
    @member.ensure_membership_in(outside)
    archived = create_channel("bot-chmute-archived")
    @bot.user.ensure_membership_in(archived)
    archived.update!(archived_at: Time.current)

    [ outside, archived ].each do |channel|
      toggle_mute(channel)
      assert_response :not_found
      assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
      set_level("muted", channel)
      assert_response :not_found
    end
    assert_equal "all", bot_membership(archived).reload.notification_level

    patch "/api/v1/channels/0/toggle_mute", headers: auth, as: :json
    assert_response :not_found
  end

  test "another organization's channel is a 404, even with a membership there" do
    other_owner = create_user("bot-chmute-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Channel Mute Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "chmute-elsewhere-room", organization: other_org, created_by: other_owner)
    @bot.user.ensure_membership_in(foreign)

    toggle_mute(foreign)
    assert_response :not_found
    set_level("muted", foreign)
    assert_response :not_found
    assert_equal "all", bot_membership(foreign).reload.notification_level
  end
end
