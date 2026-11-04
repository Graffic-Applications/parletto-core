require "test_helper"

# PCORE-298: a bot reads one message (GET …/messages/:id) and a thread
# (GET …/messages/:id/thread) in the channels and DMs it is in, so an agent
# that lost its event feed cursor can catch up one thread. Reads write
# nothing, and channels the bot isn't in stay a 404.
class BotThreadReadsTest < ActionDispatch::IntegrationTest
  LIMIT = ApplicationConstants::THREAD_REPLIES_LIMIT

  def setup
    @created_objects = []
    @user = create_user("bot-thread-owner@example.com", "Thread Owner")
    @member = create_user("bot-thread-member@example.com", "Thread Member")
    @colleague = create_user("bot-thread-colleague@example.com", "Thread Colleague")
    @organization = create_organization("Bot Thread Org")
    [ @member, @colleague ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @channel = create_channel("thread-room")
    @outside_channel = create_channel("thread-outside")
    [ @channel, @outside_channel ].each do |channel|
      [ @user, @member ].each { |user| user.ensure_membership_in(channel) }
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Thread bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @root = post_message(content: "<div><span class=\"mention\">@Thread bot</span> can you check?</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def messages_path(channel = @channel)
    "/api/v1/channels/#{channel.id}/messages"
  end

  def post_message(channel = @channel, user: @member, content: "<div>Hello</div>", **attrs)
    Message.create!(user: user, channel: channel, content: content, **attrs)
  end

  def reply(root = @root, user: @member, **attrs)
    post_message(root.channel, user: user, thread_root: root, **attrs)
  end

  def get_thread(id = @root.id, channel: @channel, **params)
    get "#{messages_path(channel)}/#{id}/thread", params: params, headers: auth, as: :json
  end

  def reply_ids
    response.parsed_body["replies"].map { |m| m["id"] }
  end

  # --- One message ---------------------------------------------------------------

  test "a bot reads a person's message in its channel, with mentions_bot" do
    @root.mentions.create!(user: @bot.user)

    get "#{messages_path}/#{@root.id}", headers: auth, as: :json

    assert_response :success
    message = response.parsed_body["message"]
    assert_equal @root.id, message["id"]
    assert_equal @channel.id, message["channel_id"]
    assert_nil message["thread_root_id"]
    assert_equal true, message["mentions_bot"]
    assert_equal "Thread Member", message["user"]["name"]
    assert_includes message["content"], "can you check?"
    assert_equal false, message["deleted"]
  end

  test "a bot reads its own message and a reply" do
    own = post_message(user: @bot.user, content: "<div>On it</div>")
    answer = reply

    get "#{messages_path}/#{own.id}", headers: auth, as: :json
    assert_response :success
    assert_equal @bot.user_id, response.parsed_body["message"]["user_id"]
    assert_equal false, response.parsed_body["message"]["mentions_bot"]

    get "#{messages_path}/#{answer.id}", headers: auth, as: :json
    assert_response :success
    assert_equal @root.id, response.parsed_body["message"]["thread_root_id"]
  end

  test "a message in a channel the bot is not in is a 404, like a missing one" do
    outside = post_message(@outside_channel)

    get "#{messages_path(@outside_channel)}/#{outside.id}", headers: auth, as: :json
    assert_response :not_found
    missing_body = response.body

    # The message id under the bot's own channel is a 404 too, so no probing
    get "#{messages_path}/#{outside.id}", headers: auth, as: :json
    assert_response :not_found
    get "#{messages_path}/0", headers: auth, as: :json
    assert_response :not_found
    assert_equal missing_body, response.body
  end

  test "a deleted message is a 404 for a bot, even its own" do
    @root.update!(deleted_at: Time.current)
    own = post_message(user: @bot.user, deleted_at: Time.current)

    [ @root, own ].each do |message|
      get "#{messages_path}/#{message.id}", headers: auth, as: :json
      assert_response :not_found
      assert_not_includes response.body, "can you check?"
    end
  end

  test "a session user's show is unchanged" do
    @root.update!(deleted_at: Time.current)

    log_in_as @member
    get "#{messages_path}/#{@root.id}", as: :json
    assert_response :success
    message = response.parsed_body["message"]
    assert_includes message["content"], "can you check?"
    assert_equal [ "content", "created_at", "id", "user" ], message.keys.sort
    reset!

    log_in_as @colleague
    @colleague.ensure_membership_in(@channel)
    get "#{messages_path}/#{@root.id}", as: :json
    assert_response :forbidden
  end

  # --- Threads ---------------------------------------------------------------------

  test "a bot reads a thread: the root and its replies, oldest first" do
    first = reply
    own = reply(user: @bot.user)
    mention = reply(content: "<div><span class=\"mention\">@Thread bot</span> and this</div>")
    mention.mentions.create!(user: @bot.user)
    @root.mentions.create!(user: @bot.user)

    get_thread

    assert_response :success
    body = response.parsed_body
    assert_equal @root.id, body["root_message"]["id"]
    assert_equal true, body["root_message"]["mentions_bot"]
    assert_equal [ first.id, own.id, mention.id ], reply_ids
    assert_equal [ false, false, true ], body["replies"].map { |m| m["mentions_bot"] }
    assert body["replies"].all? { |m| m["channel_id"] == @channel.id && m["thread_root_id"] == @root.id }
    assert_not body["has_more"]
    assert_equal first.id, body["oldest_id"]
  end

  test "a reply's id reads its whole thread" do
    first = reply
    second = reply

    get_thread(second.id)

    assert_response :success
    assert_equal @root.id, response.parsed_body["root_message"]["id"]
    assert_equal [ first.id, second.id ], reply_ids
  end

  test "a thread pages with before_id like the web client" do
    replies = Array.new(LIMIT + 2) { reply }

    get_thread
    assert_response :success
    body = response.parsed_body
    assert_equal replies.last(LIMIT).map(&:id), reply_ids
    assert body["has_more"]
    assert_equal replies[2].id, body["oldest_id"]

    get_thread(before_id: body["oldest_id"])
    assert_response :success
    assert_equal replies.first(2).map(&:id), reply_ids
    assert_not response.parsed_body["has_more"]
  end

  test "a deleted reply stays in the thread without its text; a deleted root is a 404" do
    gone = reply(content: "<div>Secret reply</div>")
    kept = reply
    gone.update!(deleted_at: Time.current)

    get_thread
    assert_response :success
    assert_equal [ gone.id, kept.id ], reply_ids
    assert_equal true, response.parsed_body["replies"].first["deleted"]
    assert_not_includes response.body, "Secret reply"

    # The deleted reply itself is gone
    get_thread(gone.id)
    assert_response :not_found

    @root.update!(deleted_at: Time.current)
    get_thread
    assert_response :not_found
    get_thread(kept.id)
    assert_response :not_found
  end

  test "a thread in a channel the bot is not in is a 404" do
    outside = post_message(@outside_channel)
    reply(outside)

    get_thread(outside.id, channel: @outside_channel)
    assert_response :not_found
    get_thread(outside.id)
    assert_response :not_found
  end

  test "a thread in the bot's DM is readable, one in a DM between people is a 404" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    question = post_message(dm)
    answer = reply(question, user: @bot.user)

    get_thread(question.id, channel: dm)
    assert_response :success
    assert_equal [ answer.id ], reply_ids

    people_dm = Channel.find_or_create_dm([ @member.id, @colleague.id ], @organization)
    private_root = post_message(people_dm, content: "<div>Just us</div>")
    reply(private_root, user: @colleague)

    get_thread(private_root.id, channel: people_dm)
    assert_response :not_found
    get "#{messages_path(people_dm)}/#{private_root.id}", headers: auth, as: :json
    assert_response :not_found
    assert_not_includes response.body, "Just us"
  end

  test "reading writes no read marks, unread counts or thread participation" do
    reply
    reply
    membership = @bot.user.channel_memberships.find_by!(channel: @channel)
    membership.update!(unread_count: 3)
    before = [ membership.reload.unread_count, membership.last_read_at ]

    assert_no_difference -> { ThreadParticipation.count } do
      assert_no_difference -> { ChannelMembership.count } do
        get_thread
        assert_response :success
        get "#{messages_path}/#{@root.id}", headers: auth, as: :json
        assert_response :success
      end
    end

    assert_equal before, [ membership.reload.unread_count, membership.last_read_at ]
    assert_not ThreadParticipation.exists?(user: @bot.user)
  end

  test "a session user's thread read is unchanged" do
    first = reply
    @root.update!(deleted_at: Time.current)

    log_in_as @member
    get "#{messages_path}/#{@root.id}/thread", as: :json

    assert_response :success
    body = response.parsed_body
    assert_equal true, body["root_message"]["deleted"]
    assert_not body["root_message"].key?("mentions_bot")
    assert_equal [ first.id ], reply_ids
  end

  # SQLite in CI; PostgreSQL counts may differ by a query or two (PCORE-242)
  test "a thread read does not run a query per reply" do
    reply
    get_thread
    few = count_queries { get_thread }

    others = Array.new(LIMIT - 1) { |i| reply(user: i.even? ? @user : @member) }
    others.first.reactions.create!(user: @user, emoji: "👍")
    others.last.reactions.create!(user: @member, emoji: "🎉")
    others.last.mentions.create!(user: @bot.user)
    many = count_queries { get_thread }

    assert_equal LIMIT, reply_ids.length
    assert_operator many, :<=, few + 2
  end

  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end

  # The test environment uses :null_store, which never counts
  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    Api::V1::BaseController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }, &block)
  end

  test "show and thread count against the bot read limit" do
    with_rate_limit_store do
      (Api::V1::BaseController::BOT_READ_LIMIT / 2).times do
        get "#{messages_path}/#{@root.id}", headers: auth, as: :json
        assert_response :success
        get_thread
        assert_response :success
      end

      get_thread
      assert_response :too_many_requests
    end
  end
end
