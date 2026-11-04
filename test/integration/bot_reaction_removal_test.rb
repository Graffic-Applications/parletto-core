require "test_helper"

# PCORE-318: a bot removes its own reaction with the route people use
# (DELETE …/messages/:id/reactions/:emoji), so an agent can swap 👀 for ✅
# when work finishes. Only the bot's own reaction goes; anyone else's is a
# 404 and stays, and channels the bot isn't in stay a 404.
class BotReactionRemovalTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-reaction-owner@example.com", "Reaction Owner")
    @member = create_user("bot-reaction-member@example.com", "Reaction Member")
    @organization = create_organization("Bot Reaction Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("reaction-room")
    @outside_channel = create_channel("reaction-outside")
    [ @channel, @outside_channel ].each do |channel|
      [ @user, @member ].each { |user| user.ensure_membership_in(channel) }
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Reaction bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @message = Message.create!(user: @member, channel: @channel, content: "<div>Please deploy</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def reaction_path(message = @message, emoji = "👀")
    "/api/v1/channels/#{message.channel_id}/messages/#{message.id}/reactions/#{ERB::Util.url_encode(emoji)}"
  end

  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def with_rate_limit_store(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    store = Api::V1::BaseController.cache_store
    store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      # The X-RateLimit-* headers (PCORE-317) read the counters
      store.stub(:read, ->(*args, **kwargs) { memory_store.read(*args, **kwargs) }) do
        store.stub(:write, ->(*args, **kwargs) { memory_store.write(*args, **kwargs) }, &block)
      end
    end
  end

  test "a bot removes its own reaction and members get the reaction update" do
    @message.reactions.create!(user: @bot.user, emoji: "👀")
    @message.reactions.create!(user: @member, emoji: "👀")

    deliveries = record_deliveries do
      delete reaction_path, headers: auth, as: :json
    end

    assert_response :success
    assert response.parsed_body["success"]
    assert_equal [ { "emoji" => "👀", "users" => [ { "id" => @member.id, "name" => @member.name } ] } ],
      response.parsed_body.dig("message", "reactions").map { |r| r.slice("emoji", "users") }
    assert_not @message.reactions.exists?(user: @bot.user)
    assert @message.reactions.exists?(user: @member, emoji: "👀")

    updates = deliveries.map(&:last).select { |payload| payload[:type] == "reaction_update" }
    assert_includes deliveries.map(&:first), @member.id
    assert updates.all? { |payload| payload[:message_id] == @message.id }
    assert_equal [ { emoji: "👀", users: [ { id: @member.id, name: @member.name } ] } ], updates.first[:reactions]
  end

  test "someone else's reaction is a 404 and stays" do
    @message.reactions.create!(user: @member, emoji: "👀")
    @message.reactions.create!(user: @bot.user, emoji: "✅")

    deliveries = record_deliveries do
      delete reaction_path, headers: auth, as: :json
    end

    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Reaction not found" ] }, response.parsed_body)
    assert @message.reactions.exists?(user: @member, emoji: "👀")
    assert @message.reactions.exists?(user: @bot.user, emoji: "✅")
    assert_empty deliveries
  end

  test "a channel the bot isn't in is a 404, even for a reaction it left there" do
    message = Message.create!(user: @member, channel: @outside_channel, content: "<div>Elsewhere</div>")
    message.reactions.create!(user: @bot.user, emoji: "👀")

    delete reaction_path(message), headers: auth, as: :json

    assert_response :not_found
    assert message.reactions.exists?(user: @bot.user, emoji: "👀")
  end

  test "removing a reaction counts as a bot write" do
    @message.reactions.create!(user: @bot.user, emoji: "👀")
    @message.reactions.create!(user: @bot.user, emoji: "🔧")

    with_rate_limit_store do
      delete reaction_path(@message, "🔧"), headers: auth, as: :json
      assert_response :success
      assert_equal "30", response.headers["X-RateLimit-Limit"]
      assert_equal "29", response.headers["X-RateLimit-Remaining"]

      29.times { post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>post</div>" } }, headers: auth, as: :json }
      assert_response :success

      delete reaction_path, headers: auth, as: :json
      assert_response :too_many_requests
    end

    assert @message.reactions.exists?(user: @bot.user, emoji: "👀")
  end

  test "a person still removes only their own reaction with a session" do
    @message.reactions.create!(user: @member, emoji: "👀")
    @message.reactions.create!(user: @bot.user, emoji: "👀")
    log_in_as @member

    delete reaction_path, as: :json

    assert_response :success
    assert_not @message.reactions.exists?(user: @member)
    assert @message.reactions.exists?(user: @bot.user, emoji: "👀")
  end
end
