require "test_helper"

# PCORE-322: every error a bot token can get from /api/v1 has one body,
# {"success":false,"errors":[...]}, so an agent parses failures with one code
# path. People's responses keep their shapes.
class BotErrorShapeTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-errors-owner@example.com", "Errors Owner")
    @member = create_user("bot-errors-member@example.com", "Errors Member")
    @organization = create_organization("Bot Errors Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("errors-room")
    @other_channel = create_channel("errors-other-room")
    @announcements = create_channel("errors-news")
    @announcements.update!(only_owners_can_post: true)
    [ @channel, @other_channel, @announcements ].each { |channel| ChannelMembership.create!(user: @user, channel: channel) }
    ChannelMembership.create!(user: @member, channel: @channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Errors bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
    @bot.user.ensure_membership_in(@announcements)
    @person_message = @channel.messages.create!(user: @member, content: "<div>Deploying?</div>")
  end

  def auth(token = @bot.token)
    { "Authorization" => "Bearer #{token}" }
  end

  def messages_path(channel = @channel)
    "/api/v1/channels/#{channel.id}/messages"
  end

  def assert_error_shape(status, errors = nil)
    assert_response status
    body = response.parsed_body
    assert_equal %w[errors success], body.keys.sort, "#{status}: #{body}"
    assert_equal false, body["success"]
    assert body["errors"].is_a?(Array) && body["errors"].any? && body["errors"].all?(String), "#{status}: #{body}"
    assert_equal errors, body["errors"] if errors
    assert_equal "application/json", response.media_type
  end

  def with_stores(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    store = Api::V1::BaseController.cache_store
    store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      store.stub(:read, ->(*args, **kwargs) { memory_store.read(*args, **kwargs) }) do
        store.stub(:write, ->(*args, **kwargs) { memory_store.write(*args, **kwargs) }) do
          Rails.stub(:cache, ActiveSupport::Cache::MemoryStore.new, &block)
        end
      end
    end
  end

  test "every bot error path has the same body" do
    # 401: unknown or revoked token
    get messages_path, headers: auth("#{Bot::TOKEN_PREFIX}nope"), as: :json
    assert_error_shape :unauthorized, [ "Invalid or revoked bot token" ]

    # 403: an endpoint bots can't use
    patch "/api/v1/channels/#{@channel.id}/archive", headers: auth, as: :json
    assert_error_shape :forbidden, [ "Bots can't use this endpoint" ]

    # 403: someone else's message
    patch "#{messages_path}/#{@person_message.id}", params: { message: { content: "<div>x</div>" } }, headers: auth, as: :json
    assert_error_shape :forbidden, [ "You can only edit your own messages." ]
    delete "#{messages_path}/#{@person_message.id}", headers: auth, as: :json
    assert_error_shape :forbidden, [ "You can only delete your own messages." ]

    # 403: an announcement channel
    post messages_path(@announcements), params: { message: { content: "<div>news</div>" } }, headers: auth, as: :json
    assert_error_shape :forbidden, [ "Only organization owners can post in this channel." ]

    # 404: a channel the bot isn't in, a missing message
    get messages_path(@other_channel), headers: auth, as: :json
    assert_error_shape :not_found
    # Reading one channel (PCORE-319) the bot isn't in, or a missing one
    get "/api/v1/channels/#{@other_channel.id}", headers: auth, as: :json
    assert_error_shape :not_found, [ "Resource not found" ]
    get "/api/v1/channels/0", headers: auth, as: :json
    assert_error_shape :not_found, [ "Resource not found" ]
    get "#{messages_path}/0", headers: auth, as: :json
    assert_error_shape :not_found

    # 404: removing a reaction the bot hasn't made
    delete "#{messages_path}/#{@person_message.id}/reactions/#{ERB::Util.url_encode("👀")}", headers: auth, as: :json
    assert_error_shape :not_found, [ "Reaction not found" ]

    # 406: no Accept: application/json
    get messages_path, headers: auth
    assert_error_shape :not_acceptable, [ "Content-Type must be application/json" ]

    # 400: missing parameters
    post messages_path, params: { content: "<div>flat</div>" }, headers: auth, as: :json
    assert_error_shape :bad_request, [ "Missing required parameter: message" ]
    get "/api/v1/bot/events", headers: auth, as: :json
    assert_error_shape :bad_request, [ "after_id is required" ]
    get messages_path, params: { after_id: 1, before_id: 2 }, headers: auth, as: :json
    assert_error_shape :bad_request, [ "after_id can't be combined with before_id or around" ]

    # 422: validation
    post messages_path, params: { message: { content: "" } }, headers: auth, as: :json
    assert_error_shape :unprocessable_entity
    post "#{messages_path}/#{@person_message.id}/reactions", params: { emoji: "" }, headers: auth, as: :json
    assert_error_shape :unprocessable_entity, [ "Emoji is required" ]
    post "#{messages_path}/#{@person_message.id}/reactions", params: { emoji: ":no-such-emoji:" }, headers: auth, as: :json
    assert_error_shape :unprocessable_entity, [ "Unknown emoji" ]
  end

  test "Idempotency-Key errors and replayed errors have the same body" do
    with_stores do
      # 400: a key over 255 characters
      post messages_path, params: { message: { content: "<div>a</div>" } }, headers: auth.merge("Idempotency-Key" => "k" * 256), as: :json
      assert_error_shape :bad_request, [ "Idempotency-Key must be at most 255 characters" ]

      # 422: the same key with a different body
      post messages_path, params: { message: { content: "<div>a</div>" } }, headers: auth.merge("Idempotency-Key" => "k1"), as: :json
      assert_response :success
      post messages_path, params: { message: { content: "<div>b</div>" } }, headers: auth.merge("Idempotency-Key" => "k1"), as: :json
      assert_error_shape :unprocessable_entity, [ "Idempotency-Key reused with a different request" ]

      # 409: a retry while the first request is still running
      cache_key = "idempotency:api/v1/bots:#{@bot.id}:#{Digest::SHA256.hexdigest("k1")}"
      Rails.cache.write(cache_key, Rails.cache.read(cache_key).merge(status: nil, body: nil))
      post messages_path, params: { message: { content: "<div>a</div>" } }, headers: auth.merge("Idempotency-Key" => "k1"), as: :json
      assert_error_shape :conflict, [ "A request with this Idempotency-Key is in progress" ]

      # A replayed 422, stored in the old shape, comes back in the new one
      post messages_path, params: { message: { content: "" } }, headers: auth.merge("Idempotency-Key" => "k2"), as: :json
      assert_error_shape :unprocessable_entity
      cache_key = "idempotency:api/v1/bots:#{@bot.id}:#{Digest::SHA256.hexdigest("k2")}"
      Rails.cache.write(cache_key, Rails.cache.read(cache_key).merge(body: { errors: [ "Content can't be blank" ] }.to_json))
      post messages_path, params: { message: { content: "" } }, headers: auth.merge("Idempotency-Key" => "k2"), as: :json
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_error_shape :unprocessable_entity, [ "Content can't be blank" ]
    end
  end

  # PCORE-326: before, ParseError fell through to the StandardError catch-all
  # and was a 500
  test "a malformed JSON body is a 400, never stored or counted as a write" do
    json_headers = { "Content-Type" => "application/json", "Accept" => "application/json" }
    reactions_path = "#{messages_path}/#{@person_message.id}/reactions"

    with_stores do
      [ messages_path, reactions_path ].each do |path|
        headers = auth.merge(json_headers, "Idempotency-Key" => "broken-#{path}")
        2.times do
          assert_no_difference -> { Message.count } do
            post path, params: '{"message":', headers: headers
          end
          assert_error_shape :bad_request, [ "Request body is not valid JSON" ]
          assert_nil response.headers["Idempotent-Replayed"]
          assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Remaining"]
        end
      end

      patch "#{messages_path}/#{@person_message.id}", params: "{nope", headers: auth.merge(json_headers)
      assert_error_shape :bad_request, [ "Request body is not valid JSON" ]

      # The same key with a fixed body runs the request
      post messages_path, params: { message: { content: "<div>fixed</div>" } }.to_json,
        headers: auth.merge(json_headers, "Idempotency-Key" => "broken-#{messages_path}")
      assert_response :success
      assert_nil response.headers["Idempotent-Replayed"]
    end
  end

  test "a malformed JSON body from a person is a JSON 400 too" do
    log_in_as @member
    Rails.env.stub(:local?, false) do
      post messages_path, params: '{"message":', headers: { "Content-Type" => "application/json", "Accept" => "application/json" }
    end
    assert_response :bad_request
    assert_equal({ "success" => false, "errors" => [ "Request body is not valid JSON" ] }, response.parsed_body)
  end

  test "a rate-limited bot gets the same body" do
    with_stores do
      Api::V1::BaseController::BOT_READ_LIMIT.times { get messages_path, headers: auth, as: :json }
      assert_response :success

      get messages_path, headers: auth, as: :json
      assert_error_shape :too_many_requests, [ "Rate limit exceeded" ]
    end
  end

  test "a 500 for a bot has the same body" do
    Rails.env.stub(:local?, false) do
      Bot.stub(:includes, ->(*) { raise "boom" }) do
        get messages_path, headers: auth, as: :json
      end
    end
    assert_error_shape :internal_server_error, [ "An unexpected error occurred. Please try again later." ]
  end

  # PCORE-325: an unmatched /api/v1 path is a JSON 404, not Rails' HTML page
  test "an unknown path is a JSON 404 for a bot, a session and no auth" do
    unknown = [
      [ :get, "/api/v1/channel/#{@channel.id}" ],
      [ :post, "/api/v1/channels/#{@channel.id}/mesages" ],
      [ :delete, "/api/v1/no/such/path.json" ],
      [ :get, "/api/v1" ]
    ]

    unknown.each do |verb, path|
      send(verb, path, headers: auth, as: :json)
      assert_error_shape :not_found, [ "Not found" ]
      # Counted as one of the bot's reads
      assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
      # Quotable in a failure report (PCORE-323)
      assert response.headers["X-Request-Id"].present?
    end

    # Without Accept: application/json too
    get "/api/v1/channel/#{@channel.id}", headers: auth
    assert_error_shape :not_found, [ "Not found" ]

    # A bad token is still a 401, so the catch-all is no way round the
    # failed-token limit
    get "/api/v1/channel/#{@channel.id}", headers: auth("#{Bot::TOKEN_PREFIX}nope"), as: :json
    assert_error_shape :unauthorized, [ "Invalid or revoked bot token" ]

    # No auth at all
    unknown.each do |verb, path|
      send(verb, path, as: :json)
      assert_error_shape :not_found, [ "Not found" ]
    end
    get "/api/v1/channel/#{@channel.id}"
    assert_error_shape :not_found, [ "Not found" ]

    # A session
    log_in_as @member
    unknown.each do |verb, path|
      send(verb, path, as: :json)
      assert_error_shape :not_found, [ "Not found" ]
    end
    get "/api/v1/channel/#{@channel.id}"
    assert_error_shape :not_found, [ "Not found" ]
  end

  # PCORE-326 meets PCORE-325: the catch-all is a BaseController too, so a
  # bot's broken body is the same 400, before any rate limit. Callers without
  # a bot token get the 404, since the catch-all never reads params.
  test "a malformed JSON body to an unknown path is a 400 for a bot, never a 500" do
    json_headers = { "Content-Type" => "application/json", "Accept" => "application/json" }
    path = "/api/v1/channels/#{@channel.id}/mesages"

    with_stores do
      Rails.env.stub(:local?, false) do
        post path, params: '{"message":', headers: auth.merge(json_headers)
      end
      assert_error_shape :bad_request, [ "Request body is not valid JSON" ]
      assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Remaining"]
    end

    post path, params: '{"message":', headers: json_headers
    assert_error_shape :not_found, [ "Not found" ]
  end

  test "known paths are unaffected by the catch-all" do
    get messages_path, headers: auth, as: :json
    assert_response :success

    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_error_shape :unauthorized, [ "Please log in to access this page." ]

    log_in_as @member
    get "/api/v1/users/current", as: :json
    assert_response :success
    get "/api/v1/channels/0/messages", as: :json
    assert_equal({ "error" => "Resource not found" }, response.parsed_body)

    routes = Rails.application.routes
    assert_equal "api/v1/not_found", routes.recognize_path("/api/v1/channel/1")[:controller]
    assert_equal "api/v1/messages", routes.recognize_path("/api/v1/channels/1/messages")[:controller]
    assert_equal "api/v1/people", routes.recognize_path("/api/v1/people")[:controller]
    # Outside /api/v1: Active Storage, the SPA and the rest keep their routes
    assert_equal "active_storage/blobs/redirect",
      routes.recognize_path("/rails/active_storage/blobs/redirect/abc/x.png")[:controller]
    assert_raises(ActionController::RoutingError) { routes.recognize_path("/api/v2/channels") }

    # Action Cable is still mounted, and other unknown paths keep Rails' page
    get "/cable"
    assert_not_equal "application/json", response.media_type
    get "/no-such-page"
    assert_response :not_found
    assert_not_equal "application/json", response.media_type
  end

  test "people's errors keep their shapes" do
    log_in_as @member
    get "/api/v1/channels/0/messages", as: :json
    assert_response :not_found
    assert_equal({ "error" => "Resource not found" }, response.parsed_body)

    post messages_path, params: { message: { content: "" } }, as: :json
    assert_response :unprocessable_entity
    assert_equal %w[errors], response.parsed_body.keys
  end
end
