require "test_helper"

# PCORE-360: with a bot token, POST /api/v1/messages/:message_id/forward (the
# route people use) forwards a message from a channel the bot is in to
# another channel it is in, under the same rules as for a person. It counts
# as a write.
class BotForwardsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-forwards-owner@example.com", "Forwards Owner")
    @teammate = create_user("bot-forwards-teammate@example.com", "Forwards Teammate")
    @organization = create_organization("Bot Forwards Org")
    OrganizationMembership.create!(user: @teammate, organization: @organization, role: "member")

    @inbox = create_channel("bot-forwards-inbox")
    @project = create_channel("bot-forwards-project")
    @other_channel = create_channel("bot-forwards-other")
    [ @inbox, @project, @other_channel ].each { |channel| @user.ensure_membership_in(channel) }
    @teammate.ensure_membership_in(@project)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Router bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@inbox)
    @bot.user.ensure_membership_in(@project)

    @message = Message.create!(user: @user, channel: @inbox, content: "<div>Deploy the billing fix</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def forward(message, to:, comment: nil, headers: auth)
    post "/api/v1/messages/#{message.id}/forward", params: { channel_id: to.id, comment: comment }.compact,
      headers: headers, as: :json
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

  test "a bot forwards a message to another channel it is in, as its author" do
    forward(@message, to: @project, comment: "For the billing project")

    assert_response :created
    body = response.parsed_body
    assert_equal true, body["success"]
    assert_equal @project.id, body.dig("message", "channel_id")
    assert_equal "Router bot", body.dig("message", "user", "name")
    assert_equal true, body.dig("message", "user", "bot")
    assert_includes body.dig("message", "content"), "For the billing project"
    assert_equal true, body.dig("message", "forwarded", "available")
    assert_equal @message.id, body.dig("message", "forwarded", "id")

    forward = Message.find(body.dig("message", "id"))
    assert_equal @bot.user, forward.user
    assert_equal @message, forward.forwarded_message
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "the forward reaches the target's members, who see the card and the bot as author" do
    deliveries = []
    NotificationBroadcaster.stub(:deliver, ->(user:, payload:) { deliveries << [ user, payload ] }) do
      forward(@message, to: @project)
    end
    assert_response :created

    messages = deliveries.select { |_, payload| payload[:message] && payload[:channel_id] == @project.id }.to_h
    assert_equal [ @user, @teammate ].sort_by(&:id), messages.keys.sort_by(&:id)
    assert_equal "Router bot", messages[@teammate][:sender_name]
    assert_equal true, messages[@teammate][:message][:user][:bot]
    # The teammate isn't in the inbox, so the card stays closed to them
    assert_equal({ available: false }, messages[@teammate][:message][:forwarded])
    assert_equal true, messages[@user][:message][:forwarded][:available]

    log_in_as @teammate
    get "/api/v1/channels/#{@project.id}/messages", as: :json
    assert_response :success
    last = response.parsed_body["messages"].last
    assert_equal "Router bot", last.dig("user", "name")
    assert_equal true, last.dig("user", "bot")
  end

  test "a forward counts as a write" do
    with_stores do
      forward(@message, to: @project)
      forward(@message, to: @project)

      assert_response :created
      assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
      assert_equal (Api::V1::BaseController::BOT_WRITE_LIMIT - 2).to_s, response.headers["X-RateLimit-Remaining"]
    end
  end

  # PCORE-364
  test "a retry with the same Idempotency-Key replays the first forward" do
    with_stores do
      headers = auth.merge("Idempotency-Key" => "forward-billing-1")
      forward(@message, to: @project, comment: "For the billing project", headers: headers)
      assert_response :created
      first = response.body

      forward(@message, to: @project, comment: "For the billing project", headers: headers)

      assert_response :created
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_equal first, response.body
      assert_equal 1, Message.where(forwarded_message: @message).count
    end
  end

  test "a message from a channel the bot isn't in is a 404" do
    message = Message.create!(user: @user, channel: @other_channel, content: "<div>Not for bots</div>")

    forward(message, to: @project)

    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
    assert_not Message.where(forwarded_message: message).exists?
  end

  test "a target channel the bot isn't in is a 404" do
    forward(@message, to: @other_channel)

    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
    assert_not Message.where(forwarded_message: @message).exists?
  end

  test "an archived target is a 404, as for a person" do
    @project.update!(archived_at: Time.current)

    forward(@message, to: @project)

    assert_response :not_found
    assert_equal false, response.parsed_body["success"]
    assert_not Message.where(forwarded_message: @message).exists?
  end

  test "a deleted message is a 404" do
    @message.update!(deleted_at: Time.current)

    forward(@message, to: @project)

    assert_response :not_found
  end

  test "another organization's message or channel is a 404" do
    home = @organization
    @organization = create_organization("Bot Forwards Other Org")
    foreign = create_channel("bot-forwards-foreign")
    @organization = home
    @bot.user.ensure_membership_in(foreign)
    foreign_message = Message.create!(user: @user, channel: foreign, content: "<div>Foreign</div>")

    forward(foreign_message, to: @project)
    assert_response :not_found

    forward(@message, to: foreign)
    assert_response :not_found
    assert_not Message.where(forwarded_message: [ @message, foreign_message ]).exists?
  end

  test "an announcement channel takes no top-level forward from a bot" do
    @project.update!(only_owners_can_post: true)

    forward(@message, to: @project)

    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ Channel::ONLY_OWNERS_CAN_POST_ERROR ] }, response.parsed_body)
  end
end
