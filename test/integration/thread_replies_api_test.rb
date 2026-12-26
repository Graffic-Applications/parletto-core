require "test_helper"

# GET /api/v1/channels/:id/messages/:id/thread pages its replies
# newest first, like the channel index: the newest THREAD_REPLIES_LIMIT, then
# older pages with before_id. around=:reply_id (a message link) loads from just
# before that reply through the newest.
class ThreadRepliesApiTest < ActionDispatch::IntegrationTest
  LIMIT = ApplicationConstants::THREAD_REPLIES_LIMIT
  HALF = ApplicationConstants::MESSAGES_AROUND_HALF_PAGE

  def setup
    @created_objects = []
    @user = create_user("thread-replies-me@example.com", "Thread Me")
    @other = create_user("thread-replies-other@example.com", "Thread Other")
    @organization = create_organization("Thread Replies Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("thread-replies-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    @root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>")
    log_in_as @user
  end

  def send_replies(count)
    Array.new(count) { |i| Message.create!(user: @other, channel: @channel, thread_root: @root, content: "<div>Reply #{i}</div>") }
  end

  def thread(params = {})
    get "/api/v1/channels/#{@channel.id}/messages/#{@root.id}/thread", params: params, as: :json
  end

  def reply_ids
    response.parsed_body["replies"].map { |m| m["id"] }
  end

  test "returns the newest page of replies, oldest first, and says older ones remain" do
    replies = send_replies(60)

    thread

    assert_response :success
    body = response.parsed_body
    assert_equal @root.id, body["root_message"]["id"]
    assert_equal replies.last(LIMIT).map(&:id), reply_ids
    assert body["has_more"]
    assert_equal replies[60 - LIMIT].id, body["oldest_id"]
  end

  test "before_id loads the older replies until the thread is exhausted" do
    replies = send_replies(60)

    thread
    thread(before_id: response.parsed_body["oldest_id"])

    assert_response :success
    assert_equal replies.first(60 - LIMIT).map(&:id), reply_ids
    assert_not response.parsed_body["has_more"]
    assert_equal replies.first.id, response.parsed_body["oldest_id"]
  end

  test "older_reply_count counts the replies before the page that aren't deleted" do
    replies = send_replies(60)
    replies[0].update_columns(deleted_at: Time.current)
    replies[59].update_columns(deleted_at: Time.current)

    thread
    assert_equal 60 - LIMIT - 1, response.parsed_body["older_reply_count"]

    thread(before_id: response.parsed_body["oldest_id"])
    assert_not response.parsed_body["has_more"]
    assert_equal 0, response.parsed_body["older_reply_count"]

    thread(around: replies[30].id)
    body = response.parsed_body
    assert body["has_more"]
    assert_equal replies.count { |r| r.id < body["oldest_id"] } - 1, body["older_reply_count"]
  end

  test "a short thread is one page" do
    replies = send_replies(3)

    thread

    assert_equal replies.map(&:id), reply_ids
    assert_not response.parsed_body["has_more"]
  end

  test "a thread without replies has no oldest_id" do
    thread

    assert_equal [], reply_ids
    assert_not response.parsed_body["has_more"]
    assert_nil response.parsed_body["oldest_id"]
  end

  test "around a late reply returns the newest page, which holds it" do
    replies = send_replies(60)

    thread({ around: replies[55].id })

    assert_includes reply_ids, replies[55].id
    assert_equal replies.last(LIMIT).map(&:id), reply_ids
    assert response.parsed_body["has_more"]
  end

  test "around an early reply loads from just before it through the newest" do
    replies = send_replies(60)

    thread({ around: replies[3].id })

    assert_equal replies.map(&:id), reply_ids
    assert_not response.parsed_body["has_more"]

    thread({ around: replies[HALF + 2].id })

    assert_equal replies[2..].map(&:id), reply_ids
    assert response.parsed_body["has_more"]
    assert_equal replies[2].id, response.parsed_body["oldest_id"]
  end

  test "around a message outside the thread falls back to the newest page" do
    replies = send_replies(60)
    elsewhere = Message.create!(user: @other, channel: @channel, content: "<div>Not a reply</div>")

    thread({ around: elsewhere.id })

    assert_response :success
    assert_equal replies.last(LIMIT).map(&:id), reply_ids
  end

  # A deleted root takes no new replies, but its replies stay readable
  test "a deleted root's replies still page and load around a link" do
    replies = send_replies(60)
    @root.update_columns(deleted_at: Time.current)

    thread
    assert_response :success
    assert response.parsed_body["root_message"]["deleted"]
    assert_equal replies.last(LIMIT).map(&:id), reply_ids

    thread(before_id: response.parsed_body["oldest_id"])
    assert_equal replies.first(60 - LIMIT).map(&:id), reply_ids

    thread({ around: replies[3].id })
    assert_equal replies.map(&:id), reply_ids
  end

  test "a non-member gets not found, never replies" do
    secret = Channel.create!(name: "thread-replies-secret", kind: :private_channel, organization: @organization, created_by: @other)
    ChannelMembership.create!(user: @other, channel: secret)
    root = Message.create!(user: @other, channel: secret, content: "<div>secret root</div>")
    Message.create!(user: @other, channel: secret, thread_root: root, content: "<div>secret reply</div>")

    get "/api/v1/channels/#{secret.id}/messages/#{root.id}/thread", params: { before_id: root.id + 100 }, as: :json

    assert_response :not_found
    assert_not_includes response.body, "secret reply"
  end
end
