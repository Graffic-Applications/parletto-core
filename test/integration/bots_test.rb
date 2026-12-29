require "test_helper"

# Owners manage bots through /api/v1/bots; scripts send the bot's
# token as "Authorization: Bearer <token>" to a few /api/v1 actions.
class BotsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bots-owner@example.com", "Bots Owner")
    @member = create_user("bots-member@example.com", "Bots Member")
    @organization = create_organization("Bots Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("deploys")
    @other_channel = create_channel("random-talk")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)
    ChannelMembership.create!(user: @user, channel: @other_channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "CI bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
    @root = @channel.messages.create!(user: @member, content: "<div>Deploying?</div>")
  end

  def auth(token = @token)
    { "Authorization" => "Bearer #{token}" }
  end

  def messages_path(channel = @channel)
    "/api/v1/channels/#{channel.id}/messages"
  end

  # The test environment uses :null_store, which never counts
  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    store = Api::V1::BaseController.cache_store
    store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      # The X-RateLimit-* headers read the counters
      store.stub(:read, ->(*args, **kwargs) { memory_store.read(*args, **kwargs) }) do
        store.stub(:write, ->(*args, **kwargs) { memory_store.write(*args, **kwargs) }, &block)
      end
    end
  end

  def assert_rate_limit_headers(limit, remaining)
    assert_equal limit.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal remaining.to_s, response.headers["X-RateLimit-Remaining"]
    assert_includes 1..Api::V1::BaseController::BOT_LIMIT_WINDOW.to_i, response.headers["X-RateLimit-Reset"].to_i
  end

  def assert_rate_limited
    assert_response :too_many_requests
    assert_equal({ "success" => false, "errors" => [ "Rate limit exceeded" ] }, response.parsed_body)
    assert response.headers["Retry-After"].to_i.positive?
  end

  # --- Managing -----------------------------------------------------------------

  test "an owner creates a bot and gets its token once" do
    log_in_as @user

    assert_difference [ "Bot.count", "User.where(bot: true).count" ], 1 do
      assert_difference -> { @organization.audit_events.where(action: "bot_created").count }, 1 do
        post "/api/v1/bots", params: { bot: { name: "Release bot" } }, as: :json
      end
    end

    assert_response :created
    body = response.parsed_body["bot"]
    token = body["token"]
    assert_match(/\Apbot_[\w-]{20,}\z/, token)
    assert_equal "Release bot", body["name"]
    assert_equal token.first(Bot::SHOWN_PREFIX_LENGTH), body["token_prefix"]
    bot = Bot.find(body["id"])
    assert_equal Bot.digest(token), bot.token_digest
    assert_not_includes bot.attributes.values.map(&:to_s), token
    assert_equal "Release bot", bot.user.name
    assert bot.user.bot?
    assert_not bot.user.member_of?(@organization)
    assert_equal "Release bot", @organization.audit_events.find_by(action: "bot_created").metadata["name"]

    get "/api/v1/bots", as: :json
    assert_response :success
    assert_equal [ "CI bot", "Release bot" ], response.parsed_body["bots"].map { |b| b["name"] }
    assert_equal [ "deploys" ], response.parsed_body["bots"].first["channels"].map { |c| c["name"] }
    assert_not_includes response.body, token
    assert_not_includes response.body, bot.token_digest
  end

  test "an owner creates a bot with an avatar" do
    log_in_as @user

    avatar = fixture_file_upload("avatar.png", "image/png")
    post "/api/v1/bots", params: { bot: { name: "Pic bot", avatar: avatar } }, headers: { "Accept" => "application/json" }

    assert_response :created
    assert Bot.find(response.parsed_body["bot"]["id"]).user.photo.attached?
  end

  test "a bot needs a name" do
    log_in_as @user

    assert_no_difference [ "Bot.count", "User.count" ] do
      post "/api/v1/bots", params: { bot: { name: " " } }, as: :json
    end
    assert_response :unprocessable_entity
    assert_equal [ "Name can't be blank", "Name is too short (minimum is 2 characters)" ], response.parsed_body["errors"]
  end

  test "an owner adds a bot to a channel they are in and removes it" do
    log_in_as @user
    not_joined = create_channel("not-joined")

    post "/api/v1/bots/#{@bot.id}/channels", params: { channel_id: @other_channel.id }, as: :json
    assert_response :success
    assert_equal %w[deploys random-talk], response.parsed_body["bot"]["channels"].map { |c| c["name"] }

    post "/api/v1/bots/#{@bot.id}/channels", params: { channel_id: not_joined.id }, as: :json
    assert_response :unprocessable_entity
    assert_not @bot.user.channel_memberships.exists?(channel: not_joined)

    delete "/api/v1/bots/#{@bot.id}/channels/#{@channel.id}", as: :json
    assert_response :success
    assert_equal %w[random-talk], response.parsed_body["bot"]["channels"].map { |c| c["name"] }
  end

  test "an owner revokes a bot: the token stops working, the bot leaves its channels, its messages stay" do
    message = @channel.messages.create!(user: @bot.user, content: "<div>Built</div>")
    log_in_as @user

    assert_difference -> { @organization.audit_events.where(action: "bot_revoked").count }, 1 do
      delete "/api/v1/bots/#{@bot.id}", as: :json
    end
    assert_response :success
    assert @bot.reload.revoked?
    assert_empty @bot.user.channel_memberships
    assert Message.exists?(message.id)

    get "/api/v1/bots", as: :json
    assert_empty response.parsed_body["bots"]

    reset!
    get messages_path, headers: auth, as: :json
    assert_response :unauthorized
  end

  test "members can't list, create or revoke bots" do
    log_in_as @member

    get "/api/v1/bots", as: :json
    assert_response :forbidden
    assert_no_difference "Bot.count" do
      post "/api/v1/bots", params: { bot: { name: "Nope" } }, as: :json
    end
    assert_response :forbidden
    delete "/api/v1/bots/#{@bot.id}", as: :json
    assert_response :forbidden
    assert_not @bot.reload.revoked?
  end

  test "an owner of another organization can't see or revoke them" do
    stranger = create_user("bots-stranger@example.com", "Stranger")
    other_org = Organization.create!(name: "Other Bots Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: stranger, organization: other_org, role: "owner")
    log_in_as stranger

    get "/api/v1/bots", as: :json
    assert_empty response.parsed_body["bots"]
    delete "/api/v1/bots/#{@bot.id}", as: :json
    assert_response :not_found
    assert_not @bot.reload.revoked?
  end

  test "the owner's export lists bots without their tokens" do
    @bot.revoke!
    export = OrganizationExport.new(organization: @organization, user: @user, base_url: "http://example.com").as_json
    entry = export[:bots].sole

    assert_equal "CI bot", entry[:name]
    assert_equal @bot.user_id, entry[:user_id]
    assert entry[:revoked_at].present?
    json = export.to_json
    assert_not_includes json, @token
    assert_not_includes json, @bot.token_digest
  end

  test "a bot's user can't log in" do
    assert_nil User.authenticate_by(email: @bot.user.email, password: "parletto-demo-42")
  end

  # --- Token auth ------------------------------------------------------------

  test "a valid token lists the bot's channels" do
    get "/api/v1/channels", headers: auth, as: :json

    assert_response :success
    assert_equal [ "deploys" ], response.parsed_body["channels"].map { |c| c["name"] }
    assert @bot.reload.last_used_at.present?
  end

  test "a valid token reads a channel's messages" do
    get messages_path, headers: auth, as: :json

    assert_response :success
    assert_equal [ "Deploying?" ], response.parsed_body["messages"].map { |m| Nokogiri::HTML(m["content"]).text.strip }
  end

  test "a valid token posts a message, a thread reply and a reaction, shown as a bot" do
    assert_difference -> { @channel.messages.where(user: @bot.user).count }, 2 do
      post messages_path, params: { message: { content: "<div>Deployed v1.2</div>" } }, headers: auth, as: :json
      assert_response :success
      assert_equal true, response.parsed_body["message"]["user"]["bot"]
      assert_equal "CI bot", response.parsed_body["message"]["user"]["name"]

      post "#{messages_path}/#{@root.id}/replies", params: { message: { content: "<div>Done</div>" } }, headers: auth, as: :json
      assert_response :success
      assert_equal @root.id, response.parsed_body["message"]["thread_root_id"]
    end

    post "#{messages_path}/#{@root.id}/reactions", params: { emoji: "🚀" }, headers: auth, as: :json
    assert_response :success
    assert @root.reactions.exists?(user: @bot.user, emoji: "🚀")

    # Members see the BOT flag too
    log_in_as @member
    get messages_path, as: :json
    bot_message = response.parsed_body["messages"].find { |m| m["user_id"] == @bot.user_id }
    assert_equal true, bot_message["user"]["bot"]
    human = response.parsed_body["messages"].find { |m| m["id"] == @root.id }
    assert_equal false, human["user"]["bot"]
  end

  test "a bot posts and replies with up to 4,000 characters, and a person has the same limit" do
    long_text = "a" * 3900
    post messages_path, params: { message: { content: "<div>#{long_text}</div>" } }, headers: auth, as: :json
    assert_response :success
    posted = Message.find(response.parsed_body["message"]["id"])
    assert_equal long_text, posted.plain_text

    post "#{messages_path}/#{@root.id}/replies", params: { message: { content: "<div>#{long_text}</div>" } }, headers: auth, as: :json
    assert_response :success
    assert_equal long_text, Message.find(response.parsed_body["message"]["id"]).plain_text

    get messages_path, headers: auth, as: :json
    assert_includes response.parsed_body["messages"].map { |m| Nokogiri::HTML(m["content"]).text.strip }, long_text

    too_long = "<div>#{'a' * 4001}</div>"
    assert_no_difference -> { Message.count } do
      post messages_path, params: { message: { content: too_long } }, headers: auth, as: :json
      assert_response :unprocessable_entity
      assert_includes response.parsed_body["errors"], "Content is too long (maximum is 4000 characters)"

      post "#{messages_path}/#{@root.id}/replies", params: { message: { content: too_long } }, headers: auth, as: :json
      assert_response :unprocessable_entity
      assert_includes response.parsed_body["errors"], "Content is too long (maximum is 4000 characters)"

      log_in_as @member
      post messages_path, params: { message: { content: too_long } }, as: :json
      assert_response :unprocessable_entity
      assert_includes response.parsed_body["errors"], "Content is too long (maximum is 4000 characters)"
    end
  end

  test "a bot reads who it is, with the user_id of the messages it posts" do
    post messages_path, params: { message: { content: "<div>Deployed v1.2</div>" } }, headers: auth, as: :json
    assert_response :success
    posted_user_id = response.parsed_body["message"]["user_id"]

    get "/api/v1/bot", headers: auth, as: :json

    assert_response :success
    assert_equal %w[bot rate_limits], response.parsed_body.keys.sort
    bot = response.parsed_body["bot"]
    assert_equal %w[created_at id last_used_at name organization user_id], bot.keys.sort
    assert_equal @bot.id, bot["id"]
    assert_equal "CI bot", bot["name"]
    assert_equal posted_user_id, bot["user_id"]
    assert_equal @bot.user_id, bot["user_id"]
    assert_equal({ "id" => @organization.id, "name" => "Bots Org" }, bot["organization"])
    assert_equal @bot.reload.created_at.iso8601, bot["created_at"]
    assert_equal @bot.last_used_at.iso8601, bot["last_used_at"]
    assert_not_includes response.body, @token
    assert_not_includes response.body, @bot.token_digest
    assert_nil bot["token"]
  end

  test "who the bot is: a revoked token is a 401, a session a 403, nobody a 401" do
    get "/api/v1/bot", as: :json
    assert_response :unauthorized

    log_in_as @member
    get "/api/v1/bot", as: :json
    assert_response :forbidden
    assert_equal [ "Only bots can use this endpoint" ], response.parsed_body["errors"]
    assert_nil response.parsed_body["bot"]

    @bot.revoke!
    get "/api/v1/bot", headers: auth, as: :json
    assert_response :unauthorized
  end

  test "who the bot is reports both rate limits, matching the headers on the same response" do
    base = Api::V1::BaseController
    window = base::BOT_LIMIT_WINDOW.to_i

    with_rate_limit_store do
      get "/api/v1/bot", headers: auth, as: :json
      assert_response :success
      limits = response.parsed_body["rate_limits"]
      assert_equal %w[read write], limits.keys.sort
      assert_equal({ "limit" => base::BOT_READ_LIMIT, "window_seconds" => window, "remaining" => base::BOT_READ_LIMIT - 1 },
        limits["read"])
      assert_equal({ "limit" => base::BOT_WRITE_LIMIT, "window_seconds" => window, "remaining" => base::BOT_WRITE_LIMIT },
        limits["write"])
      assert_equal response.headers["X-RateLimit-Limit"], limits["read"]["limit"].to_s
      assert_equal response.headers["X-RateLimit-Remaining"], limits["read"]["remaining"].to_s

      post messages_path, params: { message: { content: "<div>post</div>" } }, headers: auth, as: :json
      assert_response :success
      write_remaining = response.headers["X-RateLimit-Remaining"]

      get "/api/v1/bot", headers: auth, as: :json
      limits = response.parsed_body["rate_limits"]
      assert_equal base::BOT_WRITE_LIMIT - 1, limits["write"]["remaining"]
      assert_equal write_remaining, limits["write"]["remaining"].to_s
      assert_equal base::BOT_READ_LIMIT - 2, limits["read"]["remaining"]
      assert_equal response.headers["X-RateLimit-Remaining"], limits["read"]["remaining"].to_s
    end
  end

  test "who the bot is counts as a bot read" do
    with_rate_limit_store do
      get "/api/v1/channels", headers: auth, as: :json
      assert_response :success
      (Api::V1::BaseController::BOT_READ_LIMIT - 1).times do
        get "/api/v1/bot", headers: auth, as: :json
        assert_response :success
      end

      get "/api/v1/bot", headers: auth, as: :json
      assert_rate_limited
    end
  end

  test "a revoked token is a 401" do
    @bot.revoke!

    get "/api/v1/channels", headers: auth, as: :json
    assert_response :unauthorized
    post messages_path, params: { message: { content: "<div>x</div>" } }, headers: auth, as: :json
    assert_response :unauthorized
  end

  test "an unknown token is a 401, even next to a session" do
    log_in_as @user

    get "/api/v1/channels", headers: auth("pbot_nope"), as: :json
    assert_response :unauthorized
  end

  test "a token works only in its own organization" do
    stranger = create_user("bots-other-owner@example.com", "Other Owner")
    other_org = Organization.create!(name: "Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: stranger, organization: other_org, role: "owner")
    other_channel = Channel.create!(name: "theirs", organization: other_org, created_by: stranger)
    other_channel.channel_memberships.create!(user: stranger)

    get messages_path(other_channel), headers: auth, as: :json
    assert_response :not_found
    assert_no_difference "Message.count" do
      post messages_path(other_channel), params: { message: { content: "<div>x</div>" } }, headers: auth, as: :json
    end
    assert_response :not_found
  end

  test "a channel the bot isn't in is a 404, even a public one" do
    assert @other_channel.public_channel?

    get messages_path(@other_channel), headers: auth, as: :json
    assert_response :not_found
    assert_no_difference "Message.count" do
      post messages_path(@other_channel), params: { message: { content: "<div>x</div>" } }, headers: auth, as: :json
    end
    assert_response :not_found
  end

  # Channel preview lets members read public channels they aren't
  # in; a bot is in no organization, so it still reads only its own channels
  test "a bot reads and replies only in channels it was added to, despite channel preview" do
    @other_channel.messages.create!(user: @user, content: "<div>Not for bots</div>")
    other_root = @other_channel.messages.create!(user: @user, content: "<div>Root</div>")
    owner = create_user("bots-preview-owner@example.com", "Preview Owner")
    other_org = Organization.create!(name: "Preview Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "foreign-public", organization: other_org, created_by: owner)
    foreign.channel_memberships.create!(user: owner)
    foreign_root = foreign.messages.create!(user: owner, content: "<div>Theirs</div>")
    assert @other_channel.public_channel?
    assert foreign.public_channel?

    # A member who isn't in the channel can preview it; the bot can't
    log_in_as @member
    get messages_path(@other_channel), as: :json
    assert_response :success
    reset!

    [ [ @other_channel, other_root ], [ foreign, foreign_root ] ].each do |channel, root|
      get messages_path(channel), headers: auth, as: :json
      assert_response :not_found, "index of ##{channel.name}"
      assert_not_includes response.body, "Not for bots"

      assert_no_difference "Message.count" do
        post "#{messages_path(channel)}/#{root.id}/replies", params: { message: { content: "<div>x</div>" } }, headers: auth, as: :json
      end
      assert_response :not_found, "replies in ##{channel.name}"

      # Reading one message or a thread is a 404 there too
      get "#{messages_path(channel)}/#{root.id}", headers: auth, as: :json
      assert_response :not_found, "show in ##{channel.name}"
      get "#{messages_path(channel)}/#{root.id}/thread", headers: auth, as: :json
      assert_response :not_found, "thread in ##{channel.name}"
    end
  end

  test "every other endpoint is a 403 for a bot" do
    message = @channel.messages.create!(user: @bot.user, content: "<div>Mine</div>")
    requests = [
      [ :get, "/api/v1/bots" ],
      [ :post, "/api/v1/bots" ],
      [ :get, "/api/v1/users/current" ],
      [ :patch, "/api/v1/channels/#{@channel.id}/archive" ],
      [ :delete, "/api/v1/channels/#{@channel.id}" ],
      [ :post, "/api/v1/channels/create_dm" ],
      [ :get, "/api/v1/channels/direct_messages" ],
      [ :get, "/api/v1/organizations/#{@organization.id}" ],
      [ :get, "/api/v1/organizations/#{@organization.id}/members" ],
      [ :get, "/api/v1/incoming_webhooks" ],
      [ :get, "/api/v1/audit_events" ]
    ]

    requests.each do |verb, path|
      send(verb, path, headers: auth, as: :json)
      assert_response :forbidden, "#{verb.upcase} #{path}"
    end
    assert Message.exists?(message.id)
  end

  test "an announcement channel takes no top-level messages from a bot" do
    @channel.update!(only_owners_can_post: true)

    post messages_path, params: { message: { content: "<div>x</div>" } }, headers: auth, as: :json
    assert_response :forbidden
  end

  # --- Rate limits ---------------------------------------------------

  test "bot writes are limited to 30 a minute per bot, reads and other bots are not held back" do
    other = Bot.build_for(organization: @organization, created_by: @user, name: "Other bot")
    other.save!
    other.user.ensure_membership_in(@channel)

    with_rate_limit_store do
      10.times { post messages_path, params: { message: { content: "<div>post</div>" } }, headers: auth, as: :json }
      10.times { post "#{messages_path}/#{@root.id}/replies", params: { message: { content: "<div>reply</div>" } }, headers: auth, as: :json }
      10.times { post "#{messages_path}/#{@root.id}/reactions", params: { emoji: "🚀" }, headers: auth, as: :json }
      assert_response :success

      assert_no_difference "Message.count" do
        post messages_path, params: { message: { content: "<div>one too many</div>" } }, headers: auth, as: :json
      end
      assert_rate_limited

      post "#{messages_path}/#{@root.id}/reactions", params: { emoji: "🎉" }, headers: auth, as: :json
      assert_rate_limited

      get messages_path, headers: auth, as: :json
      assert_response :success

      post messages_path, params: { message: { content: "<div>other bot</div>" } }, headers: auth(other.token), as: :json
      assert_response :success
    end
  end

  test "10 unknown tokens from one IP within 3 minutes, then 429; a valid token still works" do
    with_rate_limit_store do
      10.times do |i|
        get messages_path, headers: auth("pbot_wrong#{i}"), as: :json
        assert_response :unauthorized
      end

      get messages_path, headers: auth("pbot_wrong-again"), as: :json
      assert_rate_limited

      get messages_path, headers: auth, as: :json
      assert_response :success

      get messages_path, headers: auth("pbot_wrong-from-elsewhere"), env: { "REMOTE_ADDR" => "203.0.113.9" }, as: :json
      assert_response :unauthorized

      travel 3.minutes + 1.second do
        get messages_path, headers: auth("pbot_wrong-later"), as: :json
        assert_response :unauthorized
      end
    end
  end

  test "members with a session aren't held to the bot limits" do
    log_in_as @member

    with_rate_limit_store do
      31.times { post messages_path, params: { message: { content: "<div>chatty</div>" } }, as: :json }
      assert_response :success
    end
  end

  # --- Retries -------------------------------------------------------

  # The test environment's :null_store forgets every key
  def with_idempotency_store(&block)
    Rails.stub(:cache, ActiveSupport::Cache::MemoryStore.new, &block)
  end

  def post_with_key(path, params, key: "retry-1", token: @token)
    post path, params: params, headers: auth(token).merge("Idempotency-Key" => key), as: :json
  end

  test "the same Idempotency-Key twice posts once and replays the first response" do
    with_idempotency_store do
      assert_difference -> { @channel.messages.where(user: @bot.user).count }, 1 do
        post_with_key messages_path, { message: { content: "<div>Deployed v1.3</div>" } }
        assert_response :success
        assert_nil response.headers["Idempotent-Replayed"]
        first = response.body

        post_with_key messages_path, { message: { content: "<div>Deployed v1.3</div>" } }
        assert_response :success
        assert_equal "true", response.headers["Idempotent-Replayed"]
        assert_equal first, response.body
        assert_equal "application/json", response.media_type
      end
    end
  end

  test "thread replies and reactions replay too" do
    with_idempotency_store do
      assert_difference -> { @root.replies.count }, 1 do
        2.times { post_with_key "#{messages_path}/#{@root.id}/replies", { message: { content: "<div>Done</div>" } }, key: "reply" }
      end
      assert_equal "true", response.headers["Idempotent-Replayed"]

      2.times { post_with_key "#{messages_path}/#{@root.id}/reactions", { emoji: "🚀" }, key: "react" }
      assert_response :success
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_equal 1, @root.reactions.where(user: @bot.user, emoji: "🚀").count
    end
  end

  test "another bot's same Idempotency-Key is its own" do
    other = Bot.build_for(organization: @organization, created_by: @user, name: "Other bot")
    other.save!
    other.user.ensure_membership_in(@channel)

    with_idempotency_store do
      assert_difference "Message.count", 2 do
        post_with_key messages_path, { message: { content: "<div>same</div>" } }
        post_with_key messages_path, { message: { content: "<div>same</div>" } }, token: other.token
        assert_response :success
        assert_nil response.headers["Idempotent-Replayed"]
      end
    end
  end

  test "an Idempotency-Key reused with a different body or path is a 422" do
    with_idempotency_store do
      post_with_key messages_path, { message: { content: "<div>first</div>" } }
      assert_response :success

      assert_no_difference "Message.count" do
        post_with_key messages_path, { message: { content: "<div>second</div>" } }
        assert_response :unprocessable_entity
        assert_equal({ "success" => false, "errors" => [ "Idempotency-Key reused with a different request" ] }, response.parsed_body)

        post_with_key "#{messages_path}/#{@root.id}/replies", { message: { content: "<div>first</div>" } }
        assert_response :unprocessable_entity
      end
    end
  end

  test "without an Idempotency-Key, or with a blank one, every post counts" do
    with_idempotency_store do
      assert_difference "Message.count", 3 do
        2.times { post messages_path, params: { message: { content: "<div>again</div>" } }, headers: auth, as: :json }
        post_with_key messages_path, { message: { content: "<div>again</div>" } }, key: ""
      end
      assert_nil response.headers["Idempotent-Replayed"]
    end
  end

  test "an Idempotency-Key over 255 characters is a 400" do
    with_idempotency_store do
      assert_no_difference "Message.count" do
        post_with_key messages_path, { message: { content: "<div>long</div>" } }, key: "k" * 256
      end
      assert_response :bad_request

      post_with_key messages_path, { message: { content: "<div>long</div>" } }, key: "k" * 255
      assert_response :success
    end
  end

  test "an Idempotency-Key is forgotten after 24 hours" do
    with_idempotency_store do
      post_with_key messages_path, { message: { content: "<div>daily</div>" } }

      travel 24.hours + 1.second do
        assert_difference "Message.count", 1 do
          post_with_key messages_path, { message: { content: "<div>daily</div>" } }
        end
        assert_nil response.headers["Idempotent-Replayed"]
      end
    end
  end

  test "a replay doesn't count against the write limit, and a rate-limited request isn't remembered" do
    with_idempotency_store do
      with_rate_limit_store do
        post_with_key messages_path, { message: { content: "<div>once</div>" } }
        29.times { post messages_path, params: { message: { content: "<div>post</div>" } }, headers: auth, as: :json }
        assert_response :success

        # The limit is used up, but the retry is answered from the first response
        post_with_key messages_path, { message: { content: "<div>once</div>" } }
        assert_response :success
        assert_equal "true", response.headers["Idempotent-Replayed"]

        post_with_key messages_path, { message: { content: "<div>later</div>" } }, key: "retry-2"
        assert_rate_limited

        travel 1.minute + 1.second do
          assert_difference "Message.count", 1 do
            post_with_key messages_path, { message: { content: "<div>later</div>" } }, key: "retry-2"
          end
          assert_response :success
          assert_nil response.headers["Idempotent-Replayed"]
        end
      end
    end
  end

  test "a retry while the first request is still running is a 409" do
    with_idempotency_store do
      # What the first request holds while it runs
      cache_key = "idempotency:api/v1/bots:#{@bot.id}:#{Digest::SHA256.hexdigest("retry-1")}"
      post_with_key messages_path, { message: { content: "<div>slow</div>" } }
      Rails.cache.write(cache_key, Rails.cache.read(cache_key).merge(status: nil, body: nil))

      assert_no_difference "Message.count" do
        post_with_key messages_path, { message: { content: "<div>slow</div>" } }
      end
      assert_response :conflict
    end
  end

  # Since PCORE-693 a person's key counts too (the Android app's notification
  # Reply), but it is theirs: the bot's same key is another request
  test "a session's Idempotency-Key is kept apart from the bot's" do
    log_in_as @member

    with_idempotency_store do
      assert_difference "Message.count", 1 do
        2.times { post messages_path, params: { message: { content: "<div>person</div>" } }, headers: { "Idempotency-Key" => "k" }, as: :json }
      end
      assert_difference "Message.count", 1 do
        post messages_path, params: { message: { content: "<div>person</div>" } }, headers: auth.merge("Idempotency-Key" => "k"), as: :json
      end
      assert_response :success
      assert_nil response.headers["Idempotent-Replayed"]
    end
  end

  # --- Rate limit headers --------------------------------------------

  test "bot reads show the read limit with remaining going down by one per call" do
    read_limit = Api::V1::BaseController::BOT_READ_LIMIT

    now = Time.current.change(usec: 0)

    with_rate_limit_store do
      travel_to now do
        get messages_path, headers: auth, as: :json
        assert_response :success
        assert_rate_limit_headers read_limit, read_limit - 1
        assert_equal "60", response.headers["X-RateLimit-Reset"]

        get "/api/v1/bot", headers: auth, as: :json
        assert_rate_limit_headers read_limit, read_limit - 2
      end

      travel_to now + 20.seconds do
        get "/api/v1/channels", headers: auth, as: :json
        assert_rate_limit_headers read_limit, read_limit - 3
        assert_equal "40", response.headers["X-RateLimit-Reset"]
      end

      # A new window starts over
      travel_to now + 1.minute + 1.second do
        get "/api/v1/channels", headers: auth, as: :json
        assert_rate_limit_headers read_limit, read_limit - 1
        assert_equal "60", response.headers["X-RateLimit-Reset"]
      end
    end
  end

  test "bot writes show the write bucket, counted apart from reads" do
    write_limit = Api::V1::BaseController::BOT_WRITE_LIMIT

    with_rate_limit_store do
      get messages_path, headers: auth, as: :json

      post messages_path, params: { message: { content: "<div>post</div>" } }, headers: auth, as: :json
      assert_response :success
      assert_rate_limit_headers write_limit, write_limit - 1

      post "#{messages_path}/#{@root.id}/reactions", params: { emoji: "🚀" }, headers: auth, as: :json
      assert_rate_limit_headers write_limit, write_limit - 2

      get messages_path, headers: auth, as: :json
      assert_rate_limit_headers Api::V1::BaseController::BOT_READ_LIMIT, Api::V1::BaseController::BOT_READ_LIMIT - 2
    end
  end

  test "a 429 still has Retry-After, with nothing remaining" do
    write_limit = Api::V1::BaseController::BOT_WRITE_LIMIT

    with_rate_limit_store do
      write_limit.times { post messages_path, params: { message: { content: "<div>post</div>" } }, headers: auth, as: :json }
      assert_rate_limit_headers write_limit, 0

      post messages_path, params: { message: { content: "<div>one too many</div>" } }, headers: auth, as: :json
      assert_rate_limited
      assert_rate_limit_headers write_limit, 0
    end
  end

  test "errors carry the headers too, but a bad token or a person's session gets none" do
    with_rate_limit_store do
      get "/api/v1/channels/0/messages", headers: auth, as: :json
      assert_response :not_found
      assert_rate_limit_headers Api::V1::BaseController::BOT_READ_LIMIT, Api::V1::BaseController::BOT_READ_LIMIT - 1

      get messages_path, headers: auth("pbot_wrong"), as: :json
      assert_response :unauthorized
      assert_nil response.headers["X-RateLimit-Limit"]

      log_in_as @member
      get messages_path, as: :json
      assert_response :success
      post messages_path, params: { message: { content: "<div>person</div>" } }, as: :json
      assert_response :success
      %w[X-RateLimit-Limit X-RateLimit-Remaining X-RateLimit-Reset].each { |header| assert_nil response.headers[header] }
    end
  end

  test "an idempotent replay shows the write bucket without counting" do
    write_limit = Api::V1::BaseController::BOT_WRITE_LIMIT

    with_idempotency_store do
      with_rate_limit_store do
        post_with_key messages_path, { message: { content: "<div>once</div>" } }
        assert_response :success
        assert_rate_limit_headers write_limit, write_limit - 1

        2.times do
          post_with_key messages_path, { message: { content: "<div>once</div>" } }
          assert_equal "true", response.headers["Idempotent-Replayed"]
          assert_rate_limit_headers write_limit, write_limit - 1
        end

        post messages_path, params: { message: { content: "<div>new</div>" } }, headers: auth, as: :json
        assert_rate_limit_headers write_limit, write_limit - 2
      end
    end
  end

  # --- Request ids ---------------------------------------------------

  def assert_request_id
    request_id = response.headers["X-Request-Id"]
    assert_match(/\A[\w-]{20,}\z/, request_id)
    request_id
  end

  test "every bot response carries an X-Request-Id, errors and 429s included" do
    with_rate_limit_store do
      get messages_path, headers: auth, as: :json
      assert_response :success
      first = assert_request_id

      get "/api/v1/channels/0/messages", headers: auth, as: :json
      assert_response :not_found
      assert_not_equal first, assert_request_id

      get messages_path, headers: auth("pbot_wrong"), as: :json
      assert_response :unauthorized
      assert_request_id

      get "/api/v1/users/current", headers: auth, as: :json
      assert_response :forbidden
      assert_request_id

      Api::V1::BaseController::BOT_WRITE_LIMIT.times { post messages_path, params: { message: { content: "<div>post</div>" } }, headers: auth, as: :json }
      post messages_path, params: { message: { content: "<div>one too many</div>" } }, headers: auth, as: :json
      assert_rate_limited
      assert_request_id
    end
  end

  test "an idempotent replay gets its own X-Request-Id, not the first response's" do
    with_idempotency_store do
      post_with_key messages_path, { message: { content: "<div>once</div>" } }
      first = assert_request_id

      post_with_key messages_path, { message: { content: "<div>once</div>" } }
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_not_equal first, assert_request_id
    end
  end

  test "an X-Request-Id the agent sends is the one answered" do
    get messages_path, headers: auth.merge("X-Request-Id" => "agent-run-42-step-7"), as: :json
    assert_response :success
    assert_equal "agent-run-42-step-7", response.headers["X-Request-Id"]
  end
end
