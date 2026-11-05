require "test_helper"

# PCORE-340: GET …/messages/:id/thread?after_id=N returns only the replies
# after that id, oldest first, with limit as in PCORE-327 and has_more and
# newest_id as in the channel's after_id read, so an agent following a long
# ticket thread reads only the new replies. Deleted replies are left out, as
# in reply_count and last_reply_id (PCORE-329). Without after_id the read is
# unchanged.
class ThreadAfterIdApiTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE
  MAX = ApplicationConstants::MAX_MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("thread-after-owner@example.com", "After Owner")
    @member = create_user("thread-after-member@example.com", "After Member")
    @organization = create_organization("Thread After Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("after-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "After bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @root = post_message(content: "<div>PCORE-12 ticket thread</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def post_message(user: @member, content: "<div>Hello</div>", **attrs)
    Message.create!(user: user, channel: @channel, content: content, **attrs)
  end

  def reply(root = @root, user: @member, **attrs)
    post_message(user: user, thread_root: root, **attrs)
  end

  def get_thread(id = @root.id, headers: auth, **params)
    get "/api/v1/channels/#{@channel.id}/messages/#{id}/thread", params: params, headers: headers, as: :json
  end

  def body
    response.parsed_body
  end

  def reply_ids
    body["replies"].map { |m| m["id"] }
  end

  test "a bot reads only the replies after its cursor, oldest first, with newest_id" do
    seen = Array.new(3) { reply }
    fresh = Array.new(2) { reply(user: @user) }

    get_thread(after_id: seen.last.id)

    assert_response :success
    assert_equal fresh.map(&:id), reply_ids
    assert_equal @root.id, body["root_message"]["id"]
    assert_equal fresh.last.id, body["root_message"]["last_reply_id"]
    assert_equal false, body["has_more"]
    assert_equal fresh.first.id, body["oldest_id"]
    assert_equal fresh.last.id, body["newest_id"]
    assert body["replies"].all? { |m| m.key?("mentions_bot") }
  end

  test "pages forward with newest_id until has_more is false, 20 by default" do
    replies = Array.new(PAGE + 5) { reply }

    get_thread(after_id: 0)
    assert_response :success
    assert_equal replies.first(PAGE).map(&:id), reply_ids
    assert_equal true, body["has_more"]

    get_thread(after_id: body["newest_id"])
    assert_equal replies.last(5).map(&:id), reply_ids
    assert_equal false, body["has_more"]

    get_thread(after_id: body["newest_id"])
    assert_equal [], reply_ids
    assert_equal false, body["has_more"]
    assert_nil body["oldest_id"]
    assert_nil body["newest_id"]
    assert_equal @root.id, body["root_message"]["id"]
  end

  test "limit sets the page size and is clamped like PCORE-327" do
    replies = Array.new(4) { reply }

    get_thread(after_id: 0, limit: 3)
    assert_equal replies.first(3).map(&:id), reply_ids
    assert_equal true, body["has_more"]

    [ 0, -2, "lots" ].each do |limit|
      get_thread(after_id: 0, limit: limit)
      assert_response :success
      assert_equal replies.map(&:id), reply_ids, "limit=#{limit.inspect}"
    end
  end

  test "a limit above the maximum is clamped to it" do
    replies = Array.new(MAX + 1) { reply }

    get_thread(after_id: 0, limit: MAX * 10)

    assert_response :success
    assert_equal replies.first(MAX).map(&:id), reply_ids
    assert_equal true, body["has_more"]
  end

  test "deleted replies are left out, so newest_id matches last_reply_id" do
    cursor = reply
    kept = reply
    gone = reply
    gone.update!(deleted_at: Time.current)

    get_thread(after_id: cursor.id)

    assert_response :success
    assert_equal [ kept.id ], reply_ids
    assert_equal kept.id, body["newest_id"]
    assert_equal kept.id, body["root_message"]["last_reply_id"]
    assert_equal 2, body["root_message"]["reply_count"]

    # A deleted reply's id still works as a cursor
    get_thread(after_id: gone.id)
    assert_equal [], reply_ids
  end

  test "deleted replies don't count toward has_more" do
    cursor = reply
    live = reply
    reply.update!(deleted_at: Time.current)

    get_thread(after_id: cursor.id, limit: 1)

    assert_equal [ live.id ], reply_ids
    assert_equal false, body["has_more"]
  end

  test "an after_id from another thread is just a position" do
    early = reply
    other_root = post_message
    other_reply = reply(other_root)
    late = reply

    get_thread(after_id: other_reply.id)

    assert_response :success
    assert_equal [ late.id ], reply_ids
    assert_not_includes reply_ids, early.id
  end

  test "a non-numeric after_id counts as 0, the oldest reply on" do
    replies = Array.new(2) { reply }

    get_thread(after_id: "abc")

    assert_response :success
    assert_equal replies.map(&:id), reply_ids
  end

  test "a reply's id reads its whole thread from the cursor" do
    first = reply
    second = reply

    get_thread(first.id, after_id: first.id)

    assert_response :success
    assert_equal @root.id, body["root_message"]["id"]
    assert_equal [ second.id ], reply_ids
  end

  test "after_id can't be combined with before_id or around" do
    first = reply

    get_thread(after_id: 0, before_id: first.id)
    assert_response :bad_request
    assert_equal false, body["success"]
    assert_equal [ "after_id can't be combined with before_id or around" ], body["errors"]

    get_thread(after_id: 0, around: first.id)
    assert_response :bad_request
  end

  test "a thread whose root is deleted is still a 404 for the bot" do
    reply
    @root.update!(deleted_at: Time.current)

    get_thread(after_id: 0)

    assert_response :not_found
    assert_equal false, body["success"]
  end

  test "without after_id the read is unchanged: newest replies with tombstones and no newest_id" do
    kept = reply
    gone = reply
    gone.update!(deleted_at: Time.current)

    get_thread(limit: 1)

    assert_response :success
    assert_equal [ kept.id, gone.id ], reply_ids
    assert_equal true, body["replies"].last["deleted"]
    assert_not body.key?("newest_id")
  end

  test "people who can see the channel page with after_id too" do
    log_in_as(@user)
    seen = reply
    fresh = Array.new(3) { reply }

    get_thread(headers: {}, after_id: seen.id, limit: 2)

    assert_response :success
    assert_equal fresh.first(2).map(&:id), reply_ids
    assert_equal true, body["has_more"]
    assert_equal fresh.second.id, body["newest_id"]
    assert_equal @root.id, body["root_message"]["id"]

    get_thread(headers: {}, after_id: body["newest_id"], limit: 2)
    assert_equal [ fresh.last.id ], reply_ids
    assert_equal false, body["has_more"]
  end
end
