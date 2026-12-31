require "test_helper"

# A bot lists the members of a channel or DM it is in, so it can
# resolve a message's user_id to a name. Never an email; any channel it
# isn't in is a 404.
class BotChannelMembersTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-members-owner@example.com", "Olive Owner")
    @member = create_user("bot-members-member@example.com", "Mia Member")
    @guest = create_user("bot-members-guest@example.com", "Gail Guest")
    @organization = create_organization("Bot Members Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")
    @channel = create_channel("members-room")
    [ @user, @member, @guest ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Members bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
  end

  def auth(bot = @bot)
    { "Authorization" => "Bearer #{bot.token}" }
  end

  def members_path(channel = @channel)
    "/api/v1/channels/#{channel.id}/members"
  end

  test "a bot lists the members of its channel, itself included, with no emails" do
    get members_path, headers: auth, as: :json

    assert_response :success
    members = response.parsed_body
    assert_equal [ "Gail Guest", "Members bot", "Mia Member", "Olive Owner" ], members.map { |m| m["name"] }
    members.each { |m| assert_equal %w[bot display_name guest id name photo_url], m.keys.sort }
    me = members.find { |m| m["id"] == @bot.user_id }
    assert_equal true, me["bot"]
    assert_equal false, members.find { |m| m["id"] == @user.id }["bot"]
    assert_equal true, members.find { |m| m["id"] == @guest.id }["guest"]
    assert_not_includes response.body, "@example.com"
  end

  test "member ids match the user_id on messages" do
    @channel.messages.create!(user: @member, content: "<div>Who's deploying?</div>")

    get "/api/v1/channels/#{@channel.id}/messages", headers: auth, as: :json
    user_id = response.parsed_body["messages"].last["user_id"]
    get members_path, headers: auth, as: :json
    assert_equal "Mia Member", response.parsed_body.find { |m| m["id"] == user_id }["name"]
  end

  test "a bot lists the members of a DM it is in" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    [ @member, @bot.user ].each { |user| user.ensure_membership_in(dm) }

    get members_path(dm), headers: auth, as: :json

    assert_response :success
    assert_equal [ @bot.user_id, @member.id ].sort, response.parsed_body.map { |m| m["id"] }.sort
  end

  test "channels the bot isn't in are a 404, like a missing one" do
    private_channel = Channel.create!(name: "members-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << private_channel
    ChannelMembership.create!(user: @user, channel: private_channel)
    public_channel = create_channel("members-lobby")
    ChannelMembership.create!(user: @user, channel: public_channel)

    get "/api/v1/channels/0/members", headers: auth, as: :json
    assert_response :not_found
    missing_body = response.body

    [ private_channel, public_channel ].each do |channel|
      get members_path(channel), headers: auth, as: :json
      assert_response :not_found, channel.name
      assert_equal missing_body, response.body
    end
  end

  test "a revoked token is a 401" do
    token = @bot.token
    @bot.revoke!

    get members_path, headers: { "Authorization" => "Bearer #{token}" }, as: :json
    assert_response :unauthorized
  end

  test "it counts as a read: still allowed once the bot's writes are used up" do
    memory_store = ActiveSupport::Cache::MemoryStore.new
    Api::V1::BaseController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      messages_path = "/api/v1/channels/#{@channel.id}/messages"
      Api::V1::BaseController::BOT_WRITE_LIMIT.times do
        post messages_path, params: { message: { content: "<div>post</div>" } }, headers: auth, as: :json
      end
      post messages_path, params: { message: { content: "<div>one too many</div>" } }, headers: auth, as: :json
      assert_response :too_many_requests

      get members_path, headers: auth, as: :json
      assert_response :success
    end
  end

  test "people still get everyone else, and owners their emails" do
    log_in_as @user
    get members_path, as: :json

    assert_response :success
    assert_not_includes response.parsed_body.map { |m| m["id"] }, @user.id
    assert_equal "bot-members-member@example.com", response.parsed_body.find { |m| m["id"] == @member.id }["email"]
  end
end
