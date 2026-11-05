require "test_helper"

# PCORE-344: with a bot token, the pins endpoints people use work in a
# channel the bot is in, for any message there, as for any member. Pinning
# and unpinning are writes, and pinning twice is a 200 no-op.
class BotPinsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-pins-owner@example.com", "Pins Owner")
    @organization = create_organization("Bot Pins Org")
    @channel = create_channel("bot-pins-room")
    @other_channel = create_channel("bot-pins-other-room")
    @user.ensure_membership_in(@channel)
    @user.ensure_membership_in(@other_channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Status bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @message = Message.create!(user: @bot.user, channel: @channel, content: "<div>Status: all green</div>")
  end

  def auth(token = @token)
    { "Authorization" => "Bearer #{token}" }
  end

  def pin(message, channel: @channel, headers: auth)
    post "/api/v1/channels/#{channel.id}/pins", params: { message_id: message.id }, headers: headers, as: :json
  end

  def unpin(message, channel: @channel)
    delete "/api/v1/channels/#{channel.id}/pins/#{message.id}", headers: auth, as: :json
  end

  # The rate limit counters and Idempotency-Keys are kept, for the block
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

  # The pin_update broadcasts sent in the block
  def pin_updates
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user, payload ] if payload[:type] == "pin_update" }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  test "a bot pins its message, people see it in the pins list and hear about it" do
    updates = pin_updates { pin(@message) }

    assert_response :success
    assert_equal true, response.parsed_body["success"]
    assert_equal @message.id, response.parsed_body.dig("pin", "message_id")
    assert_equal "Status bot", response.parsed_body.dig("pin", "pinned_by", "name")
    assert_equal @bot.user, Pin.sole.pinned_by

    assert_equal [ @user ], updates.map(&:first)
    assert_equal({ type: "pin_update", channel_id: @channel.id, message_id: @message.id, pinned: true, pin_count: 1 },
      updates.first.last)

    log_in_as @user
    get "/api/v1/channels/#{@channel.id}/pins", as: :json
    assert_response :success
    assert_equal [ @message.id ], response.parsed_body["pins"].map { |p| p["message_id"] }
  end

  test "a bot reads the pins list of its channel" do
    Pin.create!(message: @message, channel: @channel, pinned_by: @user)

    get "/api/v1/channels/#{@channel.id}/pins", headers: auth, as: :json

    assert_response :success
    assert_equal [ @message.id ], response.parsed_body["pins"].map { |p| p["message_id"] }
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "a bot pins anyone's message in its channel, a thread reply too" do
    reply = Message.create!(user: @user, channel: @channel, thread_root: @message, content: "<div>Thanks</div>")

    pin(reply)

    assert_response :success
    assert_equal reply.id, response.parsed_body.dig("pin", "message_id")
    assert_equal @message.id, response.parsed_body.dig("pin", "thread_root_id")
  end

  test "pinning an already pinned message is a 200 no-op that counts as a write" do
    with_stores do
      pin(@message)
      first_pin_id = response.parsed_body.dig("pin", "id")

      updates = pin_updates { pin(@message) }

      assert_response :success
      assert_equal first_pin_id, response.parsed_body.dig("pin", "id")
      assert_equal 1, Pin.count
      assert_empty updates
      assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
      assert_equal (Api::V1::BaseController::BOT_WRITE_LIMIT - 2).to_s, response.headers["X-RateLimit-Remaining"]

      unpin(@message)
      assert_equal (Api::V1::BaseController::BOT_WRITE_LIMIT - 3).to_s, response.headers["X-RateLimit-Remaining"]
    end
  end

  test "a retry with the same Idempotency-Key replays the first answer" do
    with_stores do
      headers = auth.merge("Idempotency-Key" => "pin-status-1")
      pin(@message, headers: headers)
      first = response.body

      updates = pin_updates { pin(@message, headers: headers) }

      assert_response :success
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_equal first, response.body
      assert_equal 1, Pin.count
      assert_empty updates
    end
  end

  test "a bot unpins, and unpinning again is still a 200" do
    Pin.create!(message: @message, channel: @channel, pinned_by: @user)

    updates = pin_updates { unpin(@message) }

    assert_response :success
    assert_not Pin.exists?
    assert_equal false, updates.sole.last[:pinned]

    updates = pin_updates { unpin(@message) }
    assert_response :success
    assert_empty updates
  end

  test "a bot can replace its pinned status message" do
    pin(@message)
    newer = Message.create!(user: @bot.user, channel: @channel, content: "<div>Status: one red</div>")

    pin(newer)
    unpin(@message)

    assert_response :success
    assert_equal [ newer ], @channel.pins.map(&:message)
  end

  test "a channel the bot isn't in is a 404, public or not" do
    message = Message.create!(user: @user, channel: @other_channel, content: "<div>Not for bots</div>")

    pin(message, channel: @other_channel)
    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)

    get "/api/v1/channels/#{@other_channel.id}/pins", headers: auth, as: :json
    assert_response :not_found

    Pin.create!(message: message, channel: @other_channel, pinned_by: @user)
    unpin(message, channel: @other_channel)
    assert_response :not_found
    assert Pin.exists?(message: message)
  end

  test "a message from another channel is a 404" do
    message = Message.create!(user: @user, channel: @other_channel, content: "<div>Elsewhere</div>")

    pin(message)

    assert_response :not_found
    assert_not Pin.exists?
  end

  test "a bot can't pin in another organization" do
    home = @organization
    @organization = create_organization("Bot Pins Other Org")
    foreign = create_channel("foreign-room")
    @organization = home
    @bot.user.ensure_membership_in(foreign)
    message = Message.create!(user: @user, channel: foreign, content: "<div>Foreign</div>")

    pin(message, channel: foreign)

    assert_response :not_found
    assert_not Pin.exists?
  end
end
