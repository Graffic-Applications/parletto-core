require "test_helper"

# PCORE-383: with a bot token, PATCH /api/v1/channels/:id/star stars or
# unstars a channel or DM the bot is in for the bot only, as it does for a
# member, so an agent marks the channels it watches most. The bot reads the
# star back as "starred" on GET /api/v1/channels and /api/v1/channels/:id,
# and its starred channels come first on GET /api/v1/unreads.
class BotChannelStarTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-chstar-owner@example.com", "Chstar Owner")
    @organization = create_organization("Bot Channel Star Org")
    @member = create_user("bot-chstar-member@example.com", "Chstar Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-chstar-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Chstar bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def star(starred, channel = @channel)
    patch "/api/v1/channels/#{channel.id}/star", params: { starred: starred }, headers: auth, as: :json
  end

  def bot_membership(channel = @channel)
    @bot.user.channel_memberships.find_by!(channel: channel)
  end

  def listed_starred(channel = @channel)
    get "/api/v1/channels", headers: auth, as: :json
    assert_response :success
    response.parsed_body["channels"].find { |listed| listed["id"] == channel.id }["starred"]
  end

  def shown_starred(channel = @channel)
    get "/api/v1/channels/#{channel.id}", headers: auth, as: :json
    assert_response :success
    response.parsed_body.dig("channel", "starred")
  end

  test "a bot stars and unstars a channel, and reads it back on its channel list and the channel" do
    assert_equal false, listed_starred
    assert_equal false, shown_starred

    star(true)
    assert_response :success
    assert_equal({ "success" => true, "starred" => true, "sidebar_section_id" => nil }, response.parsed_body)
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert bot_membership.starred_at.present?
    assert_equal true, listed_starred
    assert_equal true, shown_starred

    star(false)
    assert_response :success
    assert_equal({ "success" => true, "starred" => false, "sidebar_section_id" => nil }, response.parsed_body)
    assert_nil bot_membership.reload.starred_at
    assert_equal false, listed_starred
    assert_equal false, shown_starred
  end

  test "starring again keeps the star's time, as for people" do
    star(true)
    starred_at = bot_membership.starred_at

    travel 1.hour do
      star(true)
      assert_response :success
      assert_equal starred_at, bot_membership.reload.starred_at
    end
  end

  test "a starred channel comes first on the bot's unreads" do
    other = create_channel("bot-chstar-aaa")
    [ @member, @bot.user ].each { |user| user.ensure_membership_in(other) }
    MessageCreationService.create(params: { content: "<div>In the starred one</div>" }, user: @member,
      channel: @channel, organization: @organization)
    travel 1.minute do
      MessageCreationService.create(params: { content: "<div>Newer elsewhere</div>" }, user: @member,
        channel: other, organization: @organization)
    end

    star(true)
    get "/api/v1/unreads", headers: auth, as: :json
    assert_response :success
    assert_equal [ @channel.id, other.id ], response.parsed_body["groups"].map { |group| group["id"] }
  end

  test "only the bot's own membership is starred" do
    star(true)
    assert_equal [ nil ], @channel.channel_memberships.where.not(user: @bot.user).distinct.pluck(:starred_at)
  end

  test "a bot stars a DM it is in" do
    dm = Channel.find_or_create_dm([ @user.id, @bot.user_id ], @organization)

    star(true, dm)
    assert_response :success
    assert bot_membership(dm).starred_at.present?
    assert_nil @user.channel_memberships.find_by!(channel: dm).starred_at
    assert_equal true, listed_starred(dm)
  end

  test "a channel the bot isn't in, a missing, an archived or a deleted one is a 404" do
    outside = create_channel("bot-chstar-outside")
    @member.ensure_membership_in(outside)
    archived = create_channel("bot-chstar-archived")
    @bot.user.ensure_membership_in(archived)
    archived.update!(archived_at: Time.current)
    deleted = create_channel("bot-chstar-deleted")
    @bot.user.ensure_membership_in(deleted)
    deleted.update!(deleted_at: Time.current)

    [ outside, archived, deleted ].each do |channel|
      star(true, channel)
      assert_response :not_found
      assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
    end
    assert_nil bot_membership(archived).reload.starred_at
    assert_nil bot_membership(deleted).reload.starred_at

    patch "/api/v1/channels/0/star", params: { starred: true }, headers: auth, as: :json
    assert_response :not_found
  end

  test "another organization's channel is a 404, even with a membership there" do
    other_owner = create_user("bot-chstar-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Channel Star Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "chstar-elsewhere-room", organization: other_org, created_by: other_owner)
    @bot.user.ensure_membership_in(foreign)

    star(true, foreign)
    assert_response :not_found
    assert_nil bot_membership(foreign).reload.starred_at
  end
end
