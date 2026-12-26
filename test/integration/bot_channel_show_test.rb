require "test_helper"

# A bot reads one channel or DM it is in, as the index lists it,
# with its member count, so it can confirm where it is posting. Any channel
# it isn't in, an archived one or another organization's is a 404.
class BotChannelShowTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-show-owner@example.com", "Olive Owner")
    @member = create_user("bot-show-member@example.com", "Mia Member")
    @organization = create_organization("Bot Show Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("show-room")
    @channel.update!(description: "Where deploys are announced")
    [ @user, @member ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Show bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
  end

  def auth(bot = @bot)
    { "Authorization" => "Bearer #{bot.token}" }
  end

  def channel_path(channel = @channel)
    "/api/v1/channels/#{channel.id}"
  end

  NOT_FOUND = { "success" => false, "errors" => [ "Resource not found" ] }.freeze

  test "a bot reads its channel as the index lists it, with the member count" do
    @channel.messages.create!(user: @member, content: "<div>Not in the answer</div>")

    get "/api/v1/channels", headers: auth, as: :json
    listed = response.parsed_body["channels"].find { |c| c["id"] == @channel.id }

    get channel_path, headers: auth, as: :json

    assert_response :success
    assert_equal [ "channel" ], response.parsed_body.keys
    channel = response.parsed_body["channel"]
    assert_equal listed.merge("member_count" => 3, "can_edit_description" => true), channel
    assert_equal "show-room", channel["name"]
    assert_equal "public_channel", channel["kind"]
    assert_equal "Where deploys are announced", channel["description"]
    assert_not_includes response.body, "Not in the answer"
  end

  test "a bot reads a private channel it is in" do
    secret = Channel.create!(name: "show-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << secret
    ChannelMembership.create!(user: @user, channel: secret)
    @bot.user.ensure_membership_in(secret)

    get channel_path(secret), headers: auth, as: :json

    assert_response :success
    assert_equal "private_channel", response.parsed_body["channel"]["kind"]
    assert_equal 2, response.parsed_body["channel"]["member_count"]
  end

  test "a bot reads its DM, named after the person in it" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    [ @member, @bot.user ].each { |user| user.ensure_membership_in(dm) }

    get channel_path(dm), headers: auth, as: :json

    assert_response :success
    channel = response.parsed_body["channel"]
    assert_equal "direct_message", channel["kind"]
    assert_equal "Mia Member", channel["name"]
    assert_equal [ @member.id ], channel["dm_user_ids"]
    assert_equal 2, channel["member_count"]
  end

  test "channels the bot isn't in, archived ones and other organizations' are a 404, like a missing one" do
    public_channel = create_channel("show-lobby")
    ChannelMembership.create!(user: @user, channel: public_channel)
    secret = Channel.create!(name: "show-hidden", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << secret
    ChannelMembership.create!(user: @user, channel: secret)
    archived = create_channel("show-archived")
    @bot.user.ensure_membership_in(archived)
    archived.update!(archived_at: Time.current)
    other_dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)

    owner = create_user("bot-show-foreign@example.com", "Foreign Owner")
    other_org = Organization.create!(name: "Bot Show Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "show-foreign", organization: other_org, created_by: owner)
    foreign.channel_memberships.create!(user: owner)

    get "/api/v1/channels/0", headers: auth, as: :json
    assert_response :not_found
    assert_equal NOT_FOUND, response.parsed_body
    missing_body = response.body

    [ public_channel, secret, archived, other_dm, foreign ].each do |channel|
      get channel_path(channel), headers: auth, as: :json
      assert_response :not_found, channel.name
      assert_equal missing_body, response.body, channel.name
    end
  end

  test "a revoked token is a 401" do
    token = @bot.token
    @bot.revoke!

    get channel_path, headers: { "Authorization" => "Bearer #{token}" }, as: :json
    assert_response :unauthorized
  end

  test "it counts as a read, against the read limit" do
    memory_store = ActiveSupport::Cache::MemoryStore.new
    store = Api::V1::BaseController.cache_store
    store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      store.stub(:read, ->(*args, **kwargs) { memory_store.read(*args, **kwargs) }) do
        store.stub(:write, ->(*args, **kwargs) { memory_store.write(*args, **kwargs) }) do
          get channel_path, headers: auth, as: :json
          assert_response :success
          assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
          assert_equal (Api::V1::BaseController::BOT_READ_LIMIT - 1).to_s, response.headers["X-RateLimit-Remaining"]

          (Api::V1::BaseController::BOT_READ_LIMIT - 1).times do
            get channel_path, headers: auth, as: :json
          end
          assert_response :success
          get channel_path, headers: auth, as: :json
          assert_response :too_many_requests
        end
      end
    end
  end

  test "people still get the channel, its messages when asked, and can preview public channels" do
    @channel.messages.create!(user: @member, content: "<div>For people</div>")
    lobby = create_channel("show-preview")
    ChannelMembership.create!(user: @user, channel: lobby)

    log_in_as @member
    get channel_path, as: :json
    assert_response :success
    assert_equal %w[channel last_read_at], response.parsed_body.keys.sort
    assert_equal true, response.parsed_body["channel"]["is_member"]
    # For the channel details' About tab (PCORE-725), as bots get it
    assert_equal 3, response.parsed_body["channel"]["member_count"]

    # The latest page is opt-in (PCORE-738)
    get channel_path, params: { include: "messages" }, as: :json
    assert_response :success
    assert_equal %w[channel last_read_at messages], response.parsed_body.keys.sort
    assert_includes response.body, "For people"

    get channel_path(lobby), as: :json
    assert_response :success
    assert_equal false, response.parsed_body["channel"]["is_member"]
  end
end
