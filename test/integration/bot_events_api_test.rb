require "test_helper"

# PCORE-294: GET /api/v1/bot/events?after_id=:id is one feed per bot: new
# top-level messages and thread replies in every channel the bot is in, and
# in its DMs (PCORE-296), oldest first, with the after_id paging of
# PCORE-270. Bots only.
class BotEventsApiTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("bot-events-owner@example.com", "Events Owner")
    @member = create_user("bot-events-member@example.com", "Events Member")
    @organization = create_organization("Bot Events Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("events-room")
    @other_channel = create_channel("events-other-room")
    @outside_channel = create_channel("events-outside-room")
    [ @channel, @other_channel, @outside_channel ].each do |channel|
      ChannelMembership.create!(user: @user, channel: channel)
      ChannelMembership.create!(user: @member, channel: channel)
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Events bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
    @bot.user.ensure_membership_in(@other_channel)

    @start = Message.create!(user: @member, channel: @channel, content: "<div>Before the cursor</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def post_message(channel = @channel, user: @member, **attrs)
    Message.create!(user: user, channel: channel, content: "<div>Hello</div>", **attrs)
  end

  def get_events(after_id = @start.id)
    get "/api/v1/bot/events", params: { after_id: after_id }, headers: auth, as: :json
  end

  def ids
    response.parsed_body["events"].map { |e| e["id"] }
  end

  test "a bot sees top-level messages from all of its channels, oldest first" do
    first = post_message(@channel)
    second = post_message(@other_channel)

    get_events

    assert_response :success
    assert_equal [ first.id, second.id ], ids
    event = response.parsed_body["events"].last
    assert_equal @other_channel.id, event["channel_id"]
    assert_nil event["thread_root_id"]
    assert_equal "Events Member", event["user"]["name"]
    assert_not response.parsed_body["has_more"]
    assert_equal second.id, response.parsed_body["newest_id"]
  end

  test "a bot sees thread replies in its channels, also those not sent to the channel" do
    root = post_message(@channel, user: @bot.user)
    reply = post_message(@channel, thread_root: root)

    get_events

    assert_response :success
    assert_equal [ reply.id ], ids
    assert_equal root.id, response.parsed_body["events"].first["thread_root_id"]
  end

  test "nothing from a channel the bot is not in, or a DM between people" do
    post_message(@outside_channel)
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    post_message(dm)

    get_events

    assert_response :success
    assert_equal [], ids
    assert_nil response.parsed_body["newest_id"]
  end

  # PCORE-296: a bot hears its own DMs only through the feed
  test "messages in the bot's own DM, marked when they mention it" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    plain = post_message(dm)
    mentioning = MessageCreationService.create(params: { content: "<div><span class=\"mention\">@Events bot</span> deploy</div>" },
      user: @member, channel: @channel, organization: @organization)

    get_events

    assert_response :success
    assert_equal [ plain.id, mentioning.id ], ids
    assert_equal dm.id, response.parsed_body["events"].first["channel_id"]
    assert_equal [ false, true ], response.parsed_body["events"].map { |e| e["mentions_bot"] }
  end

  test "a channel the bot was removed from stops appearing" do
    post_message(@other_channel)
    @bot.user.channel_memberships.find_by!(channel: @other_channel).destroy!

    get_events

    assert_response :success
    assert_equal [], ids
  end

  test "nothing the bot posted itself, and no deleted messages" do
    post_message(@channel, user: @bot.user)
    post_message(@channel, deleted_at: Time.current)
    kept = post_message(@channel)

    get_events

    assert_response :success
    assert_equal [ kept.id ], ids
  end

  test "pages forward with after_id, and a deleted id works as a cursor" do
    messages = Array.new(PAGE + 3) { |i| post_message(i.even? ? @channel : @other_channel) }

    get_events

    assert_response :success
    body = response.parsed_body
    assert_equal messages.first(PAGE).map(&:id), ids
    assert body["has_more"]
    assert_equal messages[PAGE - 1].id, body["newest_id"]

    messages[PAGE - 1].update!(deleted_at: Time.current)
    get_events(body["newest_id"])

    assert_response :success
    body = response.parsed_body
    assert_equal messages.last(3).map(&:id), ids
    assert_not body["has_more"]
    assert_equal messages.last.id, body["newest_id"]

    get_events(body["newest_id"])

    assert_response :success
    body = response.parsed_body
    assert_equal [], body["events"]
    assert_not body["has_more"]
    assert_nil body["newest_id"]
  end

  test "the feed does not run a query per event" do
    post_message(@channel)
    get_events
    few = count_queries { get_events }

    root = post_message(@channel)
    Array.new(PAGE - 2) { |i| post_message(i.even? ? @other_channel : @channel, thread_root: i.even? ? nil : root) }
    root.reactions.create!(user: @user, emoji: "👍")
    root.reactions.create!(user: @member, emoji: "🎉")
    many = count_queries { get_events }

    assert_equal PAGE, ids.length
    assert_operator many, :<=, few + 2
  end

  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end

  test "after_id is required" do
    get "/api/v1/bot/events", headers: auth, as: :json

    assert_response :bad_request
  end

  test "a member with a session gets a 403" do
    post_message(@channel)
    log_in_as(@member)

    get "/api/v1/bot/events", params: { after_id: @start.id }, as: :json

    assert_response :forbidden
    assert_equal [ "Only bots can use this endpoint" ], response.parsed_body["errors"]
    assert_nil response.parsed_body["events"]
  end

  test "without a token or a session it is a 401" do
    get "/api/v1/bot/events", params: { after_id: @start.id }, as: :json

    assert_response :unauthorized
  end

  # The test environment uses :null_store, which never counts
  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    Api::V1::BaseController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
  end

  test "counts against the bot read limit, shared with its other reads" do
    with_rate_limit_store do
      get "/api/v1/channels", headers: auth, as: :json
      assert_response :success
      (Api::V1::BaseController::BOT_READ_LIMIT - 1).times do
        get_events
        assert_response :success
      end

      get_events
      assert_response :too_many_requests
    end
  end
end
