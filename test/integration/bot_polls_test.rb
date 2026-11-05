require "test_helper"

# PCORE-357: with a bot token, the vote endpoint people use works on a poll in
# a channel the bot is in, under the same rules as for a person. Voting is a
# write and takes an Idempotency-Key; creating polls stays people-only.
class BotPollsTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("bot-polls-owner@example.com", "Polls Owner")
    @organization = create_organization("Bot Polls Org")
    @channel = create_channel("bot-polls-room")
    @other_channel = create_channel("bot-polls-other-room")
    @user.ensure_membership_in(@channel)
    @user.ensure_membership_in(@other_channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Poll bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @poll = poll_in(@channel)
    @pizza, @sushi = @poll.options.to_a
  end

  def auth(token = @token)
    { "Authorization" => "Bearer #{token}" }
  end

  def poll_in(channel, duration_minutes: nil)
    message = Message.new(user: @user, channel: channel, content: "<div>📊 Poll: Lunch?</div>")
    message.poll = Poll.build_from(question: "Lunch?", option_texts: %w[Pizza Sushi], duration_minutes: duration_minutes)
    message.save!
    message.poll
  end

  def vote(option, poll: @poll, channel: @channel, headers: auth)
    post "/api/v1/channels/#{channel.id}/polls/#{poll.id}/vote", params: { option_id: option.id }, headers: headers, as: :json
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

  test "a bot votes and the poll results include its vote, for people too" do
    assert_broadcasts(NotificationsChannel.broadcasting_for(@user), 1) do
      vote(@pizza)
    end

    assert_response :success
    assert_equal true, response.parsed_body["success"]
    json = response.parsed_body["poll"]
    assert_equal @pizza.id, json["my_option_id"]
    assert_equal 1, json["total_votes"]
    assert_equal @bot.user, @poll.votes.sole.user
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    # The bot's own reads show its vote
    get "/api/v1/channels/#{@channel.id}/messages/#{@poll.message_id}", headers: auth, as: :json
    assert_response :success
    assert_equal @pizza.id, response.parsed_body.dig("message", "poll", "my_option_id")

    log_in_as @user
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    poll_json = response.parsed_body["messages"].find { |m| m["id"] == @poll.message_id }["poll"]
    assert_equal 1, poll_json["total_votes"]
    assert_nil poll_json["my_option_id"]
    assert_equal({ @pizza.id => 1, @sushi.id => 0 }, poll_json["options"].to_h { |o| [ o["id"], o["votes_count"] ] })
  end

  test "voting again moves the bot's vote, as for a person" do
    vote(@pizza)
    vote(@sushi)

    assert_response :success
    assert_equal @sushi.id, response.parsed_body.dig("poll", "my_option_id")
    assert_equal 1, response.parsed_body.dig("poll", "total_votes")
    assert_equal @sushi, @poll.votes.sole.poll_option
  end

  test "a poll in a channel the bot isn't in is a 404" do
    other_poll = poll_in(@other_channel)

    assert_no_difference "PollVote.count" do
      vote(other_poll.options.first, poll: other_poll, channel: @other_channel)
    end
    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)

    # Nor through a channel it is in
    assert_no_difference "PollVote.count" do
      vote(other_poll.options.first, poll: other_poll)
    end
    assert_response :not_found
  end

  test "another poll's option is a 404" do
    other_option = poll_in(@channel).options.first

    assert_no_difference "PollVote.count" do
      vote(other_option)
    end
    assert_response :not_found
  end

  test "a closed poll is a 422 and keeps no vote" do
    @poll.close!

    assert_no_difference "PollVote.count" do
      vote(@pizza)
    end
    assert_response :unprocessable_entity
    assert_equal({ "success" => false, "errors" => [ "This poll is closed." ] }, response.parsed_body)
  end

  test "a deleted poll is a 422" do
    @poll.message.update!(deleted_at: Time.current)

    assert_no_difference "PollVote.count" do
      vote(@pizza)
    end
    assert_response :unprocessable_entity
  end

  test "creating a poll is still a 403 for a bot" do
    assert_no_difference "Poll.count" do
      post "/api/v1/channels/#{@channel.id}/polls", params: { poll: { question: "Lunch?", options: %w[Pizza Sushi] } },
        headers: auth, as: :json
    end
    assert_response :forbidden
    assert_equal [ "Bots can't use this endpoint" ], response.parsed_body["errors"]
  end

  test "voting counts as a write" do
    with_stores do
      vote(@pizza)
      assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
      assert_equal (Api::V1::BaseController::BOT_WRITE_LIMIT - 1).to_s, response.headers["X-RateLimit-Remaining"]

      Api::V1::BaseController::BOT_WRITE_LIMIT.times { vote(@sushi) }
      assert_response :too_many_requests
    end
  end

  test "a retry with the same Idempotency-Key is answered once" do
    with_stores do
      vote(@pizza, headers: auth.merge("Idempotency-Key" => "vote-1"))
      assert_response :success
      first_body = response.body
      remaining = response.headers["X-RateLimit-Remaining"]

      vote(@pizza, headers: auth.merge("Idempotency-Key" => "vote-1"))
      assert_response :success
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_equal first_body, response.body
      assert_equal remaining, response.headers["X-RateLimit-Remaining"]
      assert_equal 1, @poll.votes.count
    end
  end
end
