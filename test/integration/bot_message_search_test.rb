require "test_helper"

# PCORE-336: a bot searches one channel it is in by text
# (GET /api/v1/channels/:channel_id/messages/search?q=), so an agent that
# restarted can find the thread it opened for a ticket without paging the
# history. Newest first, limit as in PCORE-327, the bot message JSON, and
# channels the bot isn't in stay a 404.
class BotMessageSearchTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE
  MAX = ApplicationConstants::MAX_MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("bot-search-owner@example.com", "Search Owner")
    @member = create_user("bot-search-member@example.com", "Search Member")
    @organization = create_organization("Bot Search Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("search-room")
    @outside_channel = create_channel("search-outside")
    [ @channel, @outside_channel ].each do |channel|
      [ @user, @member ].each { |user| user.ensure_membership_in(channel) }
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Search bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def search(channel = @channel, **params)
    get "/api/v1/channels/#{channel.id}/messages/search", params: params, headers: auth, as: :json
  end

  def post_message(channel = @channel, user: @member, content: "<div>Hello</div>", **attrs)
    Message.create!(user: user, channel: channel, content: content, **attrs)
  end

  def ids
    response.parsed_body["messages"].map { |m| m["id"] }
  end

  def assert_bot_not_found
    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
  end

  test "a bot finds the root it opened for a ticket, newest first, with thread info" do
    older = post_message(user: @bot.user, content: "<div>PCORE-12 earlier note</div>")
    root = post_message(user: @bot.user, content: "<div>Working on <strong>PCORE-12</strong>: add search</div>")
    reply = post_message(content: "<div>Thanks for pcore-12</div>", thread_root: root)
    post_message(content: "<div>PCORE-13 is a different ticket</div>")
    post_message(@outside_channel, content: "<div>PCORE-12 elsewhere</div>")

    search(q: "PCORE-12")

    assert_response :success
    body = response.parsed_body
    assert_equal true, body["success"]
    assert_equal "PCORE-12", body["query"]
    assert_equal [ reply.id, root.id, older.id ], ids
    assert_equal false, body["has_more"]
    assert_equal older.id, body["oldest_id"]

    found_reply, found_root = body["messages"].first(2)
    assert_equal root.id, found_reply["thread_root_id"]
    assert_equal @channel.id, found_root["channel_id"]
    assert_nil found_root["thread_root_id"]
    assert_equal 1, found_root["reply_count"]
    assert_equal reply.id, found_root["last_reply_id"]
    assert_includes found_root["content"], "PCORE-12"
  end

  test "a miss is an empty page, and deleted messages aren't found" do
    post_message(content: "<div>PCORE-12 gone</div>").update!(deleted_at: Time.current)

    search(q: "PCORE-12")

    assert_response :success
    assert_equal [], ids
    assert_equal false, response.parsed_body["has_more"]
    assert_nil response.parsed_body["oldest_id"]
  end

  test "LIKE wildcards in q are literal" do
    post_message(content: "<div>100% done</div>")
    post_message(content: "<div>100 done</div>")

    search(q: "100%")

    assert_equal 1, ids.length
  end

  test "a blank q is a 400 in the bot error shape" do
    search(q: "   ")

    assert_response :bad_request
    assert_equal({ "success" => false, "errors" => [ "q can't be blank" ] }, response.parsed_body)
  end

  test "a public channel the bot isn't in is a 404" do
    post_message(@outside_channel, content: "<div>PCORE-12 here</div>")

    search(@outside_channel, q: "PCORE-12")

    assert_bot_not_found
  end

  test "a private channel the bot isn't in is a 404, like a missing one" do
    secret = Channel.create!(name: "search-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << secret
    @user.ensure_membership_in(secret)
    post_message(secret, user: @user, content: "<div>PCORE-12 secret</div>")

    search(secret, q: "PCORE-12")
    assert_bot_not_found

    get "/api/v1/channels/0/messages/search", params: { q: "PCORE-12" }, headers: auth, as: :json
    assert_bot_not_found
  end

  test "a private channel the bot is in is searched" do
    secret = Channel.create!(name: "search-member-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << secret
    [ @user, @bot.user ].each { |user| user.ensure_membership_in(secret) }
    message = post_message(secret, user: @user, content: "<div>PCORE-12 secret</div>")

    search(secret, q: "PCORE-12")

    assert_response :success
    assert_equal [ message.id ], ids
  end

  test "limit pages with before_id, and is clamped" do
    messages = Array.new(MAX + 5) { |i| post_message(content: "<div>PCORE-7 note #{i}</div>") }
    newest_first = messages.reverse

    search(q: "PCORE-7", limit: 3)
    assert_equal newest_first.first(3).map(&:id), ids
    assert response.parsed_body["has_more"]

    search(q: "PCORE-7", limit: 3, before_id: response.parsed_body["oldest_id"])
    assert_equal newest_first[3, 3].map(&:id), ids

    search(q: "PCORE-7", limit: 500)
    assert_equal newest_first.first(MAX).map(&:id), ids
    assert response.parsed_body["has_more"]

    [ nil, 0, -1, "lots" ].each do |limit|
      search(q: "PCORE-7", limit: limit)
      assert_equal PAGE, ids.length, "limit=#{limit.inspect}"
    end
  end

  test "a before_id from another channel is a 400" do
    other = post_message(@outside_channel, content: "<div>PCORE-12</div>")

    search(q: "PCORE-12", before_id: other.id)

    assert_response :bad_request
    assert_equal false, response.parsed_body["success"]
  end

  test "a search counts as a read" do
    search(q: "PCORE-12")

    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "people who are members can search too" do
    message = post_message(content: "<div>PCORE-12</div>")
    log_in_as(@member)

    get "/api/v1/channels/#{@channel.id}/messages/search", params: { q: "pcore-12" }, as: :json

    assert_response :success
    assert_equal [ message.id ], ids
    assert_nil response.parsed_body["messages"].first["last_reply_id"]
  end
end
