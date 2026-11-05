require "test_helper"

# PCORE-341: with deletions_after, GET /api/v1/bot/events also lists
# messages the bot could already have seen (id up to after_id) that were
# deleted since that cursor, once each and without their content.
class BotEventDeletionsTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("bot-deletions-owner@example.com", "Deletions Owner")
    @member = create_user("bot-deletions-member@example.com", "Deletions Member")
    @organization = create_organization("Bot Deletions Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("deletions-room")
    @outside_channel = create_channel("deletions-outside-room")
    [ @channel, @outside_channel ].each do |channel|
      ChannelMembership.create!(user: @user, channel: channel)
      ChannelMembership.create!(user: @member, channel: channel)
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Deletions bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @start = Message.create!(user: @member, channel: @channel, content: "<div>Before the cursor</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def post_message(channel = @channel, content: "<div>Hello</div>", user: @member, thread_root: nil)
    Message.create!(user: user, channel: channel, content: content, thread_root: thread_root)
  end

  # The owner deletes it, as from the web client
  def delete(message, user: @user)
    result = MessageDeletionService.delete(message: message.reload, user: user, organization: @organization)
    assert result.success, -> { result.error.inspect }
    message.reload
  end

  def get_events(params)
    get "/api/v1/bot/events", params: params, headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  # Polls as a bot would: keeps newest_id and deletions_cursor from each answer
  def poll
    params = { after_id: @after_id }
    params[:deletions_after] = @deletions_cursor if @deletions_cursor
    body = get_events(params)
    @after_id = body["newest_id"] || @after_id
    @deletions_cursor = body["deletions_cursor"]
    body
  end

  test "a bot that read a message hears once that the owner deleted it, without its content" do
    @after_id = @start.id
    first = poll
    assert_equal [], first["events"]
    assert_match(/\A\d{4}-\d\d-\d\dT[\d:.]+Z_0\z/, first["deletions_cursor"])

    message = post_message(content: "<div>spar: deploy to production</div>")
    seen = poll
    assert_equal [ [ message.id, "new" ] ], seen["events"].map { |e| [ e["id"], e["event"] ] }

    delete(message)
    deleted = poll

    assert_equal 1, deleted["events"].length
    assert_equal({
      "event" => "deleted",
      "id" => message.id,
      "channel_id" => @channel.id,
      "thread_root_id" => nil,
      "deleted_at" => message.deleted_at.iso8601(6)
    }, deleted["events"].first)
    assert_not_includes response.body, "deploy to production"
    assert_nil deleted["newest_id"], "a deletion doesn't move after_id"
    assert_not deleted["has_more"]

    assert_equal [], poll["events"]
  end

  test "a deleted reply names its thread" do
    root = post_message
    reply = post_message(thread_root: root)
    @after_id = reply.id
    poll

    delete(reply, user: @member)

    event = poll["events"].sole
    assert_equal [ "deleted", reply.id, root.id ], event.values_at("event", "id", "thread_root_id")
  end

  test "without deletions_after the feed is unchanged" do
    message = post_message
    @after_id = message.id
    delete(message)

    body = get_events(after_id: @start.id)

    assert_equal [], body["events"]
    assert body["deletions_cursor"].present?
  end

  test "deletions made before the cursor started are not a backlog" do
    message = post_message
    delete(message)
    @after_id = message.id

    poll
    assert_equal [], poll["events"]
  end

  test "a message deleted before the bot got it never comes back" do
    @after_id = @start.id
    poll
    message = post_message
    delete(message)

    assert_equal [], poll["events"]
  end

  test "deletions in channels the bot is not in, DMs between people and the bot's own messages never appear" do
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    in_dm = post_message(dm)
    outside = post_message(@outside_channel)
    own = post_message(content: "<div>Mine</div>", user: @bot.user)
    @after_id = own.id
    poll

    delete(in_dm)
    delete(outside)
    delete(own)

    assert_equal [], poll["events"]
  end

  test "deletions in the bot's own DM appear" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    message = post_message(dm)
    @after_id = message.id
    poll

    delete(message, user: @member)

    assert_equal [ [ message.id, "deleted" ] ], poll["events"].map { |e| [ e["id"], e["event"] ] }
  end

  test "new messages, edits, then deletions in one poll" do
    edited = post_message
    gone = post_message
    @after_id = gone.id
    edits_cursor = get_events(after_id: @after_id)["edits_cursor"]
    poll

    MessageEditService.update(message: edited, params: { content: "<div>Changed</div>" }, user: @member, organization: @organization)
    delete(gone)
    newer = post_message

    body = get_events(after_id: @after_id, edits_after: edits_cursor, deletions_after: @deletions_cursor)
    assert_equal [ [ newer.id, "new" ], [ edited.id, "edited" ], [ gone.id, "deleted" ] ],
      body["events"].map { |e| [ e["id"], e["event"] ] }
  end

  test "deletions page oldest first, with has_more, and none repeats" do
    messages = Array.new(PAGE + 2) { post_message }
    @after_id = messages.last.id
    poll
    messages.each { |m| delete(m) }

    first = poll
    assert_equal messages.first(PAGE).map(&:id), first["events"].map { |e| e["id"] }
    assert first["has_more"]
    assert_nil first["newest_id"]

    second = poll
    assert_equal messages.last(2).map(&:id), second["events"].map { |e| e["id"] }
    assert_not second["has_more"]

    assert_equal [], poll["events"]
  end

  test "a malformed deletions_after is a 400" do
    [ "yesterday", "2026-11-04T10:00:00Z", "2026-11-04T10:00:00Z_x", "nope_1" ].each do |cursor|
      get "/api/v1/bot/events", params: { after_id: @start.id, deletions_after: cursor }, headers: auth, as: :json

      assert_response :bad_request
      assert_equal [ "deletions_after is invalid" ], response.parsed_body["errors"]
    end
  end
end
