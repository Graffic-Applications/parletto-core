require "test_helper"

class PollsApiTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("polls-api-owner@example.com", "Poll Owner")
    @member = create_user("polls-api-member@example.com", "Poll Member")
    @outsider = create_user("polls-api-outsider@example.com", "Poll Outsider")
    @organization = create_organization("Polls Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
    @channel = create_channel("polls")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)
    log_in_as @user
  end

  def create_poll(channel: @channel, question: "Lunch?", options: %w[Pizza Sushi Tacos], duration_minutes: nil)
    poll = { question: question, options: options, duration_minutes: duration_minutes }.compact
    post "/api/v1/channels/#{channel.id}/polls", params: { poll: poll }, as: :json
  end

  def existing_poll(duration_minutes: nil)
    message = Message.new(user: @user, channel: @channel, content: "<div>📊 Poll: Lunch?</div>")
    message.poll = Poll.build_from(question: "Lunch?", option_texts: %w[Pizza Sushi], duration_minutes: duration_minutes)
    message.save!
    message.poll
  end

  def vote(poll, option, channel: @channel)
    post "/api/v1/channels/#{channel.id}/polls/#{poll.id}/vote", params: { option_id: option.id }, as: :json
  end

  test "creates a poll message with its options" do
    assert_difference [ "Message.count", "Poll.count" ], 1 do
      create_poll
    end
    assert_response :success

    json = response.parsed_body["message"]
    assert_includes json["content"], "Poll: Lunch?"
    assert_equal "Lunch?", json["poll"]["question"]
    assert_equal %w[Pizza Sushi Tacos], json["poll"]["options"].map { |o| o["text"] }
    assert_equal 0, json["poll"]["total_votes"]
    assert_nil json["poll"]["my_option_id"]
  end

  test "escapes the question in the message text" do
    create_poll(question: "<script>alert(1)</script>")
    assert_response :success

    message = Message.order(:id).last
    assert_not_includes message.content.to_s, "<script>"
    assert_equal "<script>alert(1)</script>", message.poll.question
  end

  test "rejects fewer than 2 or more than 10 options" do
    assert_no_difference [ "Message.count", "Poll.count" ] do
      create_poll(options: [ "Only one", "" ])
      assert_response :unprocessable_entity
      assert response.parsed_body["errors"].any? { |e| e.include?("between 2 and 10") }

      create_poll(options: (1..11).map { |i| "Option #{i}" })
      assert_response :unprocessable_entity
    end
  end

  test "rejects a blank question" do
    assert_no_difference "Poll.count" do
      create_poll(question: "  ")
    end
    assert_response :unprocessable_entity
  end

  test "only channel members can create polls" do
    other = create_channel("polls-private")

    assert_no_difference "Poll.count" do
      create_poll(channel: other)
    end
    assert_response :not_found
  end

  test "cannot create polls in another organization's channel" do
    other_org = Organization.create!(name: "Polls Other Org")
    foreign = Channel.create!(name: "foreign", organization: other_org, created_by: @user)
    ChannelMembership.create!(user: @user, channel: foreign)

    assert_no_difference "Poll.count" do
      create_poll(channel: foreign)
    end
    assert_response :not_found
  end

  test "voting records the choice and changing it moves the vote" do
    poll = existing_poll
    pizza, sushi = poll.options.to_a

    vote(poll, pizza)
    assert_response :success
    assert_equal pizza.id, response.parsed_body["poll"]["my_option_id"]
    assert_equal 1, response.parsed_body["poll"]["total_votes"]

    vote(poll, sushi)
    assert_response :success
    json = response.parsed_body["poll"]
    assert_equal sushi.id, json["my_option_id"]
    assert_equal 1, json["total_votes"]
    assert_equal({ pizza.id => 0, sushi.id => 1 }, json["options"].to_h { |o| [ o["id"], o["votes_count"] ] })
    assert_equal 1, poll.votes.count
  end

  test "voting broadcasts live counts to channel members only, each with their own choice" do
    poll = existing_poll
    pizza = poll.options.first
    poll.vote!(user: @member, option: poll.options.second)

    assert_broadcasts(NotificationsChannel.broadcasting_for(@user), 1) do
      assert_broadcasts(NotificationsChannel.broadcasting_for(@member), 1) do
        assert_no_broadcasts(NotificationsChannel.broadcasting_for(@outsider)) do
          vote(poll, pizza)
        end
      end
    end

    member_payload = broadcasts(NotificationsChannel.broadcasting_for(@member)).map { |b| JSON.parse(b) }.last
    assert_equal "poll_update", member_payload["type"]
    assert_equal @channel.id, member_payload["channel_id"]
    assert_equal poll.message_id, member_payload["message_id"]
    assert_equal 2, member_payload["poll"]["total_votes"]
    assert_equal poll.options.second.id, member_payload["poll"]["my_option_id"]

    own_payload = broadcasts(NotificationsChannel.broadcasting_for(@user)).map { |b| JSON.parse(b) }.last
    assert_equal pizza.id, own_payload["poll"]["my_option_id"]
  end

  test "non-members of the channel cannot vote" do
    poll = existing_poll
    log_in_as @outsider

    assert_no_difference "PollVote.count" do
      vote(poll, poll.options.first)
    end
    assert_response :not_found
  end

  test "cannot vote with an option from another poll" do
    poll = existing_poll
    other = existing_poll

    assert_no_difference "PollVote.count" do
      vote(poll, other.options.first)
    end
    assert_response :not_found
  end

  test "cannot vote on a poll through a different channel" do
    poll = existing_poll
    other = create_channel("polls-other")
    ChannelMembership.create!(user: @user, channel: other)

    assert_no_difference "PollVote.count" do
      vote(poll, poll.options.first, channel: other)
    end
    assert_response :not_found
  end

  test "cannot vote on a poll whose message was deleted" do
    poll = existing_poll
    poll.message.update_columns(deleted_at: Time.current)

    assert_no_difference "PollVote.count" do
      vote(poll, poll.options.first)
    end
    assert_response :unprocessable_entity
  end

  test "messages index includes the poll with the viewer's own vote" do
    poll = existing_poll
    poll.vote!(user: @user, option: poll.options.second)

    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success

    json = response.parsed_body["messages"].find { |m| m["id"] == poll.message_id }
    assert_equal poll.options.second.id, json["poll"]["my_option_id"]
    assert_equal 1, json["poll"]["total_votes"]

    plain = response.parsed_body["messages"].reject { |m| m["id"] == poll.message_id }
    assert plain.all? { |m| m["poll"].nil? }
  end

  test "poll messages cannot be edited" do
    poll = existing_poll

    patch "/api/v1/channels/#{@channel.id}/messages/#{poll.message_id}",
      params: { message: { content: "<div>Changed</div>" } }, as: :json
    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Polls can't be edited."
  end

  test "a poll created with a duration schedules its close" do
    freeze_time do
      assert_enqueued_with(job: ClosePollsJob, at: 60.minutes.from_now) do
        create_poll(duration_minutes: 60)
      end
    end
    assert_response :success

    json = response.parsed_body["message"]["poll"]
    assert_equal Poll.last.closes_at.iso8601, json["closes_at"]
    assert_equal false, json["closed"]
  end

  test "a poll without a duration schedules nothing" do
    assert_no_enqueued_jobs(only: ClosePollsJob) do
      create_poll
    end
    assert_response :success
    assert_nil response.parsed_body["message"]["poll"]["closes_at"]
  end

  test "rejects a duration out of range" do
    assert_no_difference [ "Message.count", "Poll.count" ] do
      create_poll(duration_minutes: 1)
    end
    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Poll duration must be between 5 minutes and 30 days"
  end

  test "voting on a closed poll is rejected with its final state" do
    poll = existing_poll(duration_minutes: 5)
    poll.vote!(user: @member, option: poll.options.second)
    poll.close!

    assert_no_difference "PollVote.count" do
      assert_no_broadcasts(NotificationsChannel.broadcasting_for(@member)) do
        vote(poll, poll.options.first)
      end
    end
    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "This poll is closed."
    assert_equal true, response.parsed_body["poll"]["closed"]
    assert_equal 1, response.parsed_body["poll"]["total_votes"]
  end

  test "voting after the duration ran out is rejected before the job has run" do
    poll = existing_poll(duration_minutes: 5)

    travel 6.minutes do
      assert_no_difference "PollVote.count" do
        vote(poll, poll.options.first)
      end
    end
    assert_response :unprocessable_entity
  end
end
