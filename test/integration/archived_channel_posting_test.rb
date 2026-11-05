require "test_helper"

# PCORE-375: an archived channel takes no new messages, thread replies or
# polls through the API, from a member or a bot: 403 with the archived error,
# as bookmarks already refuse it. Unarchived, it takes them again. A revoked
# bot's DM keeps its own read-only error (PCORE-296).
class ArchivedChannelPostingTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("archived-posting-owner@example.com", "Archie Owner")
    @organization = create_organization("Archived Posting Org")
    @channel = create_channel("archived-posting-room")
    @user.ensure_membership_in(@channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Archive bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)

    @root = Message.create!(user: @user, channel: @channel, content: "<div>Before the archive</div>")
    @channel.update!(archived_at: Time.current)
  end

  def bot_auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  def post_message(headers: {})
    post "/api/v1/channels/#{@channel.id}/messages",
      params: { message: { content: "<div>Anyone here?</div>" } }, headers: headers, as: :json
  end

  def post_reply(headers: {}, also_in_channel: false)
    post "/api/v1/channels/#{@channel.id}/messages/#{@root.id}/replies",
      params: { message: { content: "<div>A late reply</div>", also_in_channel: also_in_channel } }, headers: headers, as: :json
  end

  def post_poll(headers: {})
    post "/api/v1/channels/#{@channel.id}/polls",
      params: { poll: { question: "Still alive?", options: %w[Yes No] } }, headers: headers, as: :json
  end

  def assert_archived_refusal
    assert_response :forbidden
    assert_equal [ Channel::ARCHIVED_ERROR ], response.parsed_body["errors"]
  end

  test "a member can't post a message, a reply or a poll in an archived channel" do
    log_in_as @user

    assert_no_difference -> { Message.count } do
      post_message
      assert_archived_refusal

      post_reply
      assert_archived_refusal

      post_reply(also_in_channel: true)
      assert_archived_refusal

      assert_no_difference -> { Poll.count } do
        post_poll
        assert_archived_refusal
      end
    end
  end

  test "a bot can't post a message, a reply or a poll in an archived channel" do
    assert_no_difference -> { Message.count } do
      post_message(headers: bot_auth)
      assert_archived_refusal

      post_reply(headers: bot_auth)
      assert_archived_refusal

      assert_no_difference -> { Poll.count } do
        post_poll(headers: bot_auth)
        assert_archived_refusal
      end
    end
  end

  test "once unarchived, the channel takes messages, replies and polls again" do
    @channel.update!(archived_at: nil)

    log_in_as @user
    post_message
    assert_response :success
    post_reply
    assert_response :success

    post_poll(headers: bot_auth)
    assert_response :success
  end

  test "a poll that closes after its channel was archived closes without a results message" do
    message = Message.new(user: @user, channel: @channel, content: "<div>📊 Poll: Lunch?</div>")
    message.poll = Poll.build_from(question: "Lunch?", option_texts: %w[Pizza Sushi], duration_minutes: 5)
    @channel.update!(archived_at: nil)
    message.save!
    @channel.update!(archived_at: Time.current)

    travel 10.minutes do
      assert_no_difference -> { Message.count } do
        ClosePollsJob.perform_now(message.poll)
      end
    end
    assert message.poll.reload.closed?
  end

  test "a revoked bot's DM keeps its read-only error" do
    dm = Channel.find_or_create_dm([ @user.id, @bot.user_id ], @organization)
    dm.update!(archived_at: Time.current)

    log_in_as @user
    post "/api/v1/channels/#{dm.id}/messages", params: { message: { content: "<div>Hello?</div>" } }, as: :json
    assert_response :forbidden
    assert_equal [ Channel::READ_ONLY_ERROR ], response.parsed_body["errors"]
  end
end
