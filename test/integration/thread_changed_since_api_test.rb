require "test_helper"

# The thread panel catches up after its cable reconnects, and follows a
# reply's live edit or delete, with the thread's after_id read: with
# changed_since and changed_from_id it gets the loaded replies edited or
# deleted since, in changed, as the channel's read does (PCORE-457).
class ThreadChangedSinceApiTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("thread-changed-viewer@example.com", "Changed Viewer")
    @author = create_user("thread-changed-author@example.com", "Changed Author")
    @organization = create_organization("Thread Changed Since Org")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("thread-changed-room")
    [ @user, @author ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    @root = Message.create!(user: @author, channel: @channel, content: "<div>Root</div>")
    @replies = Array.new(5) { |i| reply("Reply #{i}") }
    log_in_as @user
  end

  def reply(text, root: @root)
    Message.create!(user: @author, channel: @channel, thread_root_id: root.id, content: "<div>#{text}</div>")
  end

  def thread_path(root = @root)
    "/api/v1/channels/#{@channel.id}/messages/#{root.id}/thread"
  end

  def edit(message, text)
    MessageEditService.update(message: message, params: { content: "<div>#{text}</div>" }, user: @author, organization: @organization)
  end

  def delete(message)
    MessageDeletionService.delete(message: message, user: @author, organization: @organization)
  end

  def synced_at
    get thread_path, as: :json
    response.parsed_body["synced_at"]
  end

  def catch_up(since, from: @replies[1], after: @replies.last, **extra)
    get thread_path, params: { after_id: after.id, changed_since: since, changed_from_id: from.id, **extra }, as: :json
    response.parsed_body
  end

  test "every thread read says when the server read it" do
    freeze_time do
      get thread_path, as: :json
      assert_equal Time.current.utc.iso8601(6), response.parsed_body["synced_at"]

      get thread_path, params: { before_id: @replies[2].id }, as: :json
      assert_equal Time.current.utc.iso8601(6), response.parsed_body["synced_at"]

      get thread_path, params: { after_id: @replies[2].id }, as: :json
      assert_equal Time.current.utc.iso8601(6), response.parsed_body["synced_at"]
      assert_nil response.parsed_body["changed"]
    end
  end

  test "edits and deletes since the cursor, among the loaded replies, come back as they are now" do
    edit(@replies[3], "Edited before")
    since = travel(1.second) { synced_at }
    travel 2.seconds
    edit(@replies[2], "Edited after")
    delete(@replies[4])
    delete(@replies[0]) # older than the loaded ones
    newer = reply("New")

    body = catch_up(since)

    assert_response :success
    assert_equal [ newer.id ], body["replies"].map { |m| m["id"] }
    assert_equal @root.id, body.dig("root_message", "id")
    assert_equal [ @replies[2].id, @replies[4].id ], body["changed"].map { |m| m["id"] }
    edited, deleted = body["changed"]
    assert_includes edited["content"], "Edited after"
    assert edited["edited"]
    assert deleted["deleted"]
    assert_equal "", deleted["content"]
    assert_not body["changed_has_more"]
    assert_operator Time.iso8601(body["synced_at"]), :>, Time.iso8601(since)
  end

  test "one reply's id range, as the panel reads it for a live edit" do
    since = synced_at
    delete(@replies[2])
    edit(@replies[3], "Not asked for")

    body = catch_up(since, from: @replies[2], after: @replies[2], limit: 1)
    assert_equal [ @replies[2].id ], body["changed"].map { |m| m["id"] }
    assert body["changed"].first["deleted"]
    assert_equal [ @replies[3].id ], body["replies"].map { |m| m["id"] }
  end

  test "replies in other threads and channel messages stay out" do
    other_root = Message.create!(user: @author, channel: @channel, content: "<div>Other root</div>")
    other_reply = reply("Elsewhere", root: other_root)
    last = reply("Last here")
    since = synced_at
    edit(other_root, "Other root, edited")
    delete(other_reply)

    assert_equal [], catch_up(since, from: @replies.first, after: last)["changed"]
  end

  test "more than a page of changes says so" do
    many = Array.new(PAGE + 1) { |i| reply("More #{i}") }
    since = synced_at
    many.each { |m| delete(m) }

    body = catch_up(since, from: many.first, after: many.last)
    assert_equal many.first(PAGE).map(&:id), body["changed"].map { |m| m["id"] }
    assert body["changed_has_more"]
  end

  test "a changed_since that isn't a time is a 400" do
    catch_up("yesterday")
    assert_response :bad_request
    assert_equal [ "changed_since is invalid" ], response.parsed_body["errors"]
  end

  test "the changes don't run a query per reply" do
    since = synced_at
    edit(@replies[2], "One")
    catch_up(since)
    few = count_queries { catch_up(since) }

    @replies.each_with_index { |m, i| edit(m, "Edited #{i}") }
    many = count_queries { catch_up(since, from: @replies.first) }
    assert_equal 5, response.parsed_body["changed"].length

    assert_operator many, :<=, few + 2
  end

  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end
end
