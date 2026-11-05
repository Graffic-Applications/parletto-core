require "test_helper"

# PCORE-368: with a bot token, GET /api/v1/messages/search?q= (the org-wide
# search people use) finds messages in every channel and DM the bot is in, so
# an agent finds an earlier instruction without knowing the channel. Same JSON,
# filters and before cursor as for a member; archived channels stay out for a
# bot, as in its mentions list. Per-channel search is PCORE-336.
class BotOrgMessageSearchTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-org-search-owner@example.com", "Olive Owner")
    @member = create_user("bot-org-search-member@example.com", "Mia Member")
    @organization = create_organization("Bot Org Search Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-org-search-room")
    @other_room = create_channel("bot-org-search-ops")
    @outside_channel = create_channel("bot-org-search-outside")
    [ @channel, @other_room, @outside_channel ].each do |channel|
      [ @user, @member ].each { |user| user.ensure_membership_in(channel) }
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Search bot")
    @bot.save!
    @token = @bot.token
    [ @channel, @other_room ].each { |channel| @bot.user.ensure_membership_in(channel) }
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def search(**params)
    get "/api/v1/messages/search", params: params, headers: auth, as: :json
  end

  def post_message(channel = @channel, user: @member, content: "<div>Hello</div>", **attrs)
    Message.create!(user: user, channel: channel, content: content, **attrs)
  end

  def ids
    response.parsed_body["messages"].map { |m| m["id"] }
  end

  test "a bot finds matches across its channels, newest first, with the member's JSON" do
    older = post_message(content: "<div>Deploy rule: always tag the release</div>")
    root = post_message(@other_room, content: "<div>Question</div>")
    reply = post_message(@other_room, content: "<div>The deploy rule changed</div>", thread_root: root)
    post_message(content: "<div>Unrelated</div>")

    search(q: "deploy rule")

    assert_response :success
    body = response.parsed_body
    assert_equal [ reply.id, older.id ], ids
    assert_equal "deploy rule", body["query"]
    assert_equal false, body["has_more"]
    assert_nil body["next_before"]
    result = body["messages"].first
    assert_equal root.id, result["thread_root_id"]
    assert_equal "The deploy rule changed", result["excerpt"]
    assert_equal @other_room.id, result["channel"]["id"]
    assert_equal "bot-org-search-ops", result["channel"]["name"]
    assert_equal({ "id" => @member.id, "name" => "Mia Member" }, result["user"].slice("id", "name"))
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    # A member gets the same results and JSON
    log_in_as @member
    get "/api/v1/messages/search", params: { q: "deploy rule" }, as: :json
    assert_response :success
    assert_equal body["messages"], response.parsed_body["messages"]
  end

  test "a bot finds a match in a DM it is in" do
    log_in_as @member
    post "/api/v1/channels/create_dm", params: { member_ids: [ @bot.user_id ],
      message: { content: "<div>Remember the secret handshake</div>" } }, as: :json
    assert_response :success
    dm = Channel.find(response.parsed_body["channel_id"])

    search(q: "handshake")

    assert_response :success
    assert_equal [ dm.messages.sole.id ], ids

    # in:@name narrows to DMs with that person
    search(q: "in:@mia handshake")
    assert_equal [ dm.messages.sole.id ], ids
    search(q: "in:@olive handshake")
    assert_equal [], ids
  end

  test "channels it isn't in, left, archived or deleted, other organizations and deleted messages stay out" do
    visible = post_message(content: "<div>needle here</div>")
    post_message(content: "<div>needle deleted</div>").update_columns(deleted_at: Time.current)
    post_message(@outside_channel, content: "<div>needle not a member</div>")

    left = create_channel("bot-org-search-left")
    @bot.user.ensure_membership_in(left)
    post_message(left, content: "<div>needle before leaving</div>")
    delete "/api/v1/channels/#{left.id}/leave", headers: auth, as: :json
    assert_response :success

    archived = create_channel("bot-org-search-archived")
    @bot.user.ensure_membership_in(archived)
    post_message(archived, content: "<div>needle archived</div>")
    archived.update_columns(archived_at: Time.current)

    removed = create_channel("bot-org-search-removed")
    @bot.user.ensure_membership_in(removed)
    post_message(removed, content: "<div>needle deleted channel</div>")
    removed.update_columns(deleted_at: Time.current)

    other_organization = Organization.create!(name: "Other Bot Org Search Org")
    @created_objects << other_organization
    elsewhere = Channel.create!(name: "elsewhere", organization: other_organization, created_by: @user)
    @created_objects << elsewhere
    @bot.user.ensure_membership_in(elsewhere)
    post_message(elsewhere, user: @user, content: "<div>needle other org</div>")

    search(q: "needle")

    assert_response :success
    assert_equal [ visible.id ], ids

    # Naming an archived channel finds nothing, and comes back unknown
    search(q: "in:bot-org-search-archived needle")
    assert_equal [], ids
    assert_equal({ "id" => nil, "name" => "bot-org-search-archived" }, response.parsed_body["filters"]["channel"])

    # A person still searches their archived channels
    @user.ensure_membership_in(archived)
    log_in_as @user
    get "/api/v1/messages/search", params: { q: "in:bot-org-search-archived needle" }, as: :json
    assert_equal 1, response.parsed_body["messages"].length
  end

  test "filters work for a bot as for a member" do
    tagged = post_message(content: "<div>status <a href=\"https://example.com\">link</a></div>")
    own = post_message(@other_room, user: @bot.user, content: "<div>status from the bot</div>")
    post_message(@other_room, content: "<div>status from Mia</div>")

    search(q: "in:#bot-org-search-room status")
    assert_equal [ tagged.id ], ids
    assert_equal({ "id" => @channel.id, "name" => "bot-org-search-room" }, response.parsed_body["filters"]["channel"])

    search(q: "from:@search status")
    assert_equal [ own.id ], ids
    assert_equal "search", response.parsed_body["filters"]["from"]

    search(q: "has:link status")
    assert_equal [ tagged.id ], ids
  end

  test "a bot pages with next_before" do
    messages = Array.new(Message::SEARCH_LIMIT + 1) { |i| post_message(content: "<div>page item #{i}</div>") }

    search(q: "page item")
    assert_response :success
    body = response.parsed_body
    assert_equal Message::SEARCH_LIMIT, body["messages"].length
    assert body["has_more"]
    assert body["next_before"].present?

    search(q: "page item", before: body["next_before"])
    assert_response :success
    assert_equal [ messages.first.id ], ids
    assert_equal false, response.parsed_body["has_more"]
    assert_nil response.parsed_body["next_before"]
  end

  test "a blank query finds nothing, and a bad cursor is a 400 in the bot error shape" do
    post_message(content: "<div>anything</div>")

    search(q: "  ")
    assert_response :success
    assert_equal [], ids

    search(q: "anything", before: "nope")
    assert_response :bad_request
    assert_equal({ "success" => false, "errors" => [ "Invalid cursor" ] }, response.parsed_body)
  end

  test "a revoked bot's token is a 401" do
    @bot.revoke!

    search(q: "anything")
    assert_response :unauthorized
  end
end
