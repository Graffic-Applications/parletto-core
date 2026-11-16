require "test_helper"

# The web app catches up after its cable reconnects with one after_id read:
# with changed_since (a synced_at from an earlier read) and changed_from_id
# (its oldest loaded message) it also gets the loaded messages edited or
# deleted since, in changed.
class MessagesChangedSinceApiTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("changed-viewer@example.com", "Changed Viewer")
    @author = create_user("changed-author@example.com", "Changed Author")
    @organization = create_organization("Changed Since Org")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("changed-room")
    [ @user, @author ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    @messages = Array.new(5) { |i| Message.create!(user: @author, channel: @channel, content: "<div>Message #{i}</div>") }
    log_in_as @user
  end

  def messages_path
    "/api/v1/channels/#{@channel.id}/messages"
  end

  def edit(message, text)
    MessageEditService.update(message: message, params: { content: "<div>#{text}</div>" }, user: @author, organization: @organization)
  end

  def delete(message)
    MessageDeletionService.delete(message: message, user: @author, organization: @organization)
  end

  def synced_at
    get messages_path, as: :json
    response.parsed_body["synced_at"]
  end

  def catch_up(since, from: @messages[1], after: @messages.last, **extra)
    get messages_path, params: { after_id: after.id, changed_since: since, changed_from_id: from.id, **extra }, as: :json
    response.parsed_body
  end

  test "every read says when the server read it" do
    freeze_time do
      get messages_path, as: :json
      assert_equal Time.current.utc.iso8601(6), response.parsed_body["synced_at"]

      get messages_path, params: { around: @messages[2].id }, as: :json
      assert_equal Time.current.utc.iso8601(6), response.parsed_body["synced_at"]

      get messages_path, params: { after_id: @messages[2].id }, as: :json
      assert_equal Time.current.utc.iso8601(6), response.parsed_body["synced_at"]
      assert_nil response.parsed_body["changed"]
    end
  end

  test "edits and deletes since the cursor, among the loaded messages, come back as they are now" do
    edit(@messages[3], "Edited before")
    since = travel(1.second) { synced_at }
    travel 2.seconds
    edit(@messages[2], "Edited after")
    delete(@messages[4])
    delete(@messages[0]) # older than the loaded ones
    newer = Message.create!(user: @author, channel: @channel, content: "<div>New</div>")

    body = catch_up(since)

    assert_response :success
    assert_equal [ newer.id ], body["messages"].map { |m| m["id"] }
    assert_equal [ @messages[2].id, @messages[4].id ], body["changed"].map { |m| m["id"] }
    edited, deleted = body["changed"]
    assert_includes edited["content"], "Edited after"
    assert edited["edited"]
    assert deleted["deleted"]
    assert_equal "", deleted["content"]
    assert_not body["changed_has_more"]
    assert_operator Time.iso8601(body["synced_at"]), :>, Time.iso8601(since)
  end

  test "a change in the same instant as the cursor still comes back" do
    freeze_time do
      since = synced_at
      edit(@messages[2], "Same instant")

      assert_equal [ @messages[2].id ], catch_up(since)["changed"].map { |m| m["id"] }
    end
  end

  test "nothing changed gives an empty list" do
    since = synced_at
    body = catch_up(since)
    assert_equal [], body["changed"]
    assert_not body["changed_has_more"]
  end

  test "without changed_from_id only after_id itself is checked" do
    since = synced_at
    edit(@messages[3], "Edited")
    edit(@messages.last, "Edited last")

    get messages_path, params: { after_id: @messages.last.id, changed_since: since }, as: :json
    assert_equal [ @messages.last.id ], response.parsed_body["changed"].map { |m| m["id"] }
  end

  test "more than a page of changes says so" do
    many = Array.new(PAGE + 1) { |i| Message.create!(user: @author, channel: @channel, content: "<div>More #{i}</div>") }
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

  test "thread replies stay out unless also sent to the channel, like the index" do
    since = synced_at
    reply = Message.create!(user: @author, channel: @channel, thread_root_id: @messages[2].id, content: "<div>Reply</div>")
    delete(reply)

    assert_equal [], catch_up(since, after: reply)["changed"]
  end

  test "the changes don't run a query per message" do
    since = synced_at
    edit(@messages[2], "One")
    catch_up(since)
    few = count_queries { catch_up(since) }

    @messages.each_with_index { |m, i| edit(m, "Edited #{i}") }
    many = count_queries { catch_up(since, from: @messages.first) }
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
