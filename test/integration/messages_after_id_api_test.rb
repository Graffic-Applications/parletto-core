require "test_helper"

# PCORE-270: GET /api/v1/channels/:id/messages?after_id=:id pages forward from a
# cursor, oldest first, so a bot can poll for new messages. Same timeline and
# visibility as the index; after_id with before_id or around is a 400.
class MessagesAfterIdApiTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("after-id-owner@example.com", "After Owner")
    @member = create_user("after-id-member@example.com", "After Member")
    @organization = create_organization("After Id Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("after-id-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Poll bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def messages_path(channel = @channel)
    "/api/v1/channels/#{channel.id}/messages"
  end

  def send_messages(count, channel: @channel)
    Array.new(count) { |i| Message.create!(user: @member, channel: channel, content: "<div>Message #{i}</div>") }
  end

  def ids
    response.parsed_body["messages"].map { |m| m["id"] }
  end

  test "a bot gets only the messages after its cursor, oldest first, across two pages" do
    seen = send_messages(3)
    newer = send_messages(PAGE + 5)

    get messages_path, params: { after_id: seen.last.id }, headers: auth, as: :json

    assert_response :success
    body = response.parsed_body
    assert_equal newer.first(PAGE).map(&:id), ids
    assert body["has_more"]
    assert_equal newer[PAGE - 1].id, body["newest_id"]
    assert_equal newer.first.id, body["oldest_id"]

    get messages_path, params: { after_id: body["newest_id"] }, headers: auth, as: :json

    assert_response :success
    body = response.parsed_body
    assert_equal newer.last(5).map(&:id), ids
    assert_not body["has_more"]
    assert_equal newer.last.id, body["newest_id"]

    get messages_path, params: { after_id: body["newest_id"] }, headers: auth, as: :json

    assert_response :success
    body = response.parsed_body
    assert_equal [], body["messages"]
    assert_not body["has_more"]
    assert_nil body["newest_id"]
    assert_nil body["oldest_id"]
  end

  test "thread replies stay out unless also sent to the channel, like the index" do
    root = send_messages(1).first
    Message.create!(user: @member, channel: @channel, thread_root: root, content: "<div>Quiet reply</div>")
    loud = Message.create!(user: @member, channel: @channel, thread_root: root, also_in_channel: true, content: "<div>Loud reply</div>")

    get messages_path, params: { after_id: root.id }, headers: auth, as: :json

    assert_response :success
    assert_equal [ loud.id ], ids
  end

  test "a deleted message's id works as the cursor" do
    before, gone, after = send_messages(3)
    gone.update!(deleted_at: Time.current)

    get messages_path, params: { after_id: gone.id }, headers: auth, as: :json

    assert_response :success
    assert_equal [ after.id ], ids
    assert_not_includes ids, before.id
  end

  # PCORE-320
  test "a cursor past the newest message gives an empty page, and a non-numeric one counts as 0" do
    messages = send_messages(2)

    get messages_path, params: { after_id: messages.last.id + 1000 }, headers: auth, as: :json
    assert_response :success
    assert_equal [], response.parsed_body["messages"]
    assert_nil response.parsed_body["newest_id"]

    get messages_path, params: { after_id: "abc" }, headers: auth, as: :json
    assert_response :success
    assert_equal messages.map(&:id), ids
  end

  test "a deleted message after the cursor comes back as a tombstone, like the index" do
    seen, gone = send_messages(2)
    gone.update!(deleted_at: Time.current)

    get messages_path, params: { after_id: seen.id }, headers: auth, as: :json

    assert_response :success
    assert_equal [ gone.id ], ids
    assert response.parsed_body["messages"].first["deleted"]
    assert_equal "", response.parsed_body["messages"].first["content"]
  end

  test "polling writes no read state for the bot" do
    messages = send_messages(2)
    membership = @bot.user.channel_memberships.find_by!(channel: @channel)

    assert_no_changes -> { membership.reload.attributes } do
      get messages_path, params: { after_id: messages.first.id }, headers: auth, as: :json
    end
    assert_response :success
  end

  # The rich text content used to be loaded once per message (PCORE-320)
  test "a page does not run a query per message, after_id or not" do
    seen = send_messages(1).first
    send_messages(1)
    get messages_path, params: { after_id: seen.id }, headers: auth, as: :json
    few_after = count_queries { get messages_path, params: { after_id: seen.id }, headers: auth, as: :json }
    few_index = count_queries { get messages_path, headers: auth, as: :json }

    newer = send_messages(PAGE)
    newer.first(3).each { |m| m.reactions.create!(user: @user, emoji: "👍") }
    many_after = count_queries { get messages_path, params: { after_id: seen.id }, headers: auth, as: :json }
    assert_equal PAGE, ids.length
    many_index = count_queries { get messages_path, headers: auth, as: :json }
    assert_equal PAGE, ids.length

    assert_operator many_after, :<=, few_after + 2
    assert_operator many_index, :<=, few_index + 2
  end

  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end

  test "after_id with before_id or around is a 400" do
    messages = send_messages(3)

    get messages_path, params: { after_id: messages.first.id, before_id: messages.last.id }, headers: auth, as: :json
    assert_response :bad_request
    assert_equal [ "after_id can't be combined with before_id or around" ], response.parsed_body["errors"]

    get messages_path, params: { after_id: messages.first.id, around: messages[1].id }, headers: auth, as: :json
    assert_response :bad_request
  end

  test "before_id still pages backwards, newest page first, without newest_id" do
    messages = send_messages(PAGE + 5)

    get messages_path, headers: auth, as: :json
    body = response.parsed_body
    assert_equal messages.last(PAGE).map(&:id), ids
    assert body["has_more"]
    assert_equal %w[has_more messages oldest_id success], body.keys.sort

    get messages_path, params: { before_id: body["oldest_id"] }, headers: auth, as: :json
    body = response.parsed_body
    assert_equal messages.first(5).map(&:id), ids
    assert_not body["has_more"]
    assert_equal %w[has_more messages oldest_id success], body.keys.sort
  end

  test "works for a member with a session" do
    messages = send_messages(3)
    log_in_as @user

    get messages_path, params: { after_id: messages.first.id }, as: :json

    assert_response :success
    assert_equal messages.last(2).map(&:id), ids
    assert_equal messages.last.id, response.parsed_body["newest_id"]
  end

  test "keeps the index's visibility: preview for members, 404 for guests and bots outside the channel" do
    public_channel = create_channel("after-id-public")
    ChannelMembership.create!(user: @member, channel: public_channel)
    messages = send_messages(2, channel: public_channel)

    # A member who hasn't joined can preview a public channel (PCORE-258)
    log_in_as @user
    get messages_path(public_channel), params: { after_id: messages.first.id }, as: :json
    assert_response :success
    assert_equal [ messages.last.id ], ids

    # A bot reads only channels it was added to
    get messages_path(public_channel), params: { after_id: messages.first.id }, headers: auth, as: :json
    assert_response :not_found

    # A guest sees only the channels they were added to (PCORE-252)
    guest = create_user("after-id-guest@example.com", "After Guest")
    OrganizationMembership.create!(user: guest, organization: @organization, role: "guest")
    ChannelMembership.create!(user: guest, channel: @channel)
    log_in_as guest
    get messages_path(public_channel), params: { after_id: messages.first.id }, as: :json
    assert_response :not_found
  end
end
