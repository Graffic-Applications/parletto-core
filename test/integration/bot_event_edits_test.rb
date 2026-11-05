require "test_helper"

# PCORE-335: with edits_after, GET /api/v1/bot/events also lists edits to
# messages the bot could already have seen (id up to after_id), once per
# edit, with their current content, on a cursor of their own.
class BotEventEditsTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("bot-edits-owner@example.com", "Edits Owner")
    @member = create_user("bot-edits-member@example.com", "Edits Member")
    @organization = create_organization("Bot Edits Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("edits-room")
    @outside_channel = create_channel("edits-outside-room")
    [ @channel, @outside_channel ].each do |channel|
      ChannelMembership.create!(user: @user, channel: channel)
      ChannelMembership.create!(user: @member, channel: channel)
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Edits bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @start = Message.create!(user: @member, channel: @channel, content: "<div>Before the cursor</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def post_message(channel = @channel, content: "<div>Hello</div>")
    Message.create!(user: @member, channel: channel, content: content)
  end

  def edit(message, content, user: @member)
    result = MessageEditService.update(message: message.reload, params: { content: content },
      user: user, organization: @organization)
    assert result.success, -> { result.errors.inspect }
    message.reload
  end

  def get_events(after_id, edits_after = nil)
    params = { after_id: after_id }
    params[:edits_after] = edits_after if edits_after
    get "/api/v1/bot/events", params: params, headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  # Polls as a bot would: keeps newest_id and edits_cursor from each answer
  def poll
    body = get_events(@after_id, @edits_cursor)
    @after_id = body["newest_id"] || @after_id
    @edits_cursor = body["edits_cursor"]
    body
  end

  test "a bot sees an edit to a message it saw once, with the new content, and never again" do
    @after_id = @start.id
    first = poll
    assert_equal [], first["events"]
    assert_match(/\A\d{4}-\d\d-\d\dT[\d:.]+Z_0\z/, first["edits_cursor"])

    message = post_message(content: "<div>spar: a thread per tiket</div>")
    seen = poll
    assert_equal [ message.id ], seen["events"].map { |e| e["id"] }
    assert_equal "new", seen["events"].first["event"]
    assert_nil seen["events"].first["edited_at"]

    edit(message, "<div>spar: a thread per ticket</div>")
    edited = poll

    assert_equal [ message.id ], edited["events"].map { |e| e["id"] }
    event = edited["events"].first
    assert_equal "edited", event["event"]
    assert event["edited"]
    assert_equal message.edited_at.iso8601(6), event["edited_at"]
    assert_includes event["content"], "a thread per ticket"
    assert_equal @channel.id, event["channel_id"]
    assert_equal false, event["mentions_bot"]
    assert_nil edited["newest_id"], "an edit doesn't move after_id"
    assert_not edited["has_more"]

    assert_equal [], poll["events"]

    edit(message, "<div>spar: one thread per ticket</div>")
    again = poll
    assert_equal [ [ message.id, "edited" ] ], again["events"].map { |e| [ e["id"], e["event"] ] }
    assert_includes again["events"].first["content"], "one thread per ticket"
  end

  test "without edits_after the feed lists new messages only, as before" do
    message = post_message
    edit(message, "<div>Fixed</div>")
    newer = post_message

    body = get_events(@start.id)

    assert_equal [ [ message.id, "new" ], [ newer.id, "new" ] ], body["events"].map { |e| [ e["id"], e["event"] ] }
    assert_equal newer.id, body["newest_id"]
    assert body["edits_cursor"].present?
  end

  test "edits made before the cursor started are not a backlog" do
    message = post_message
    edit(message, "<div>Fixed long ago</div>")
    @after_id = message.id

    poll
    assert_equal [], poll["events"]
  end

  test "a new message edited before the bot got it comes back once, as new" do
    @after_id = @start.id
    poll
    message = post_message
    edit(message, "<div>Fixed before the poll</div>")

    body = poll
    assert_equal [ [ message.id, "new" ] ], body["events"].map { |e| [ e["id"], e["event"] ] }
    assert_includes body["events"].first["content"], "Fixed before the poll"
    assert body["events"].first["edited_at"].present?

    assert_equal [], poll["events"]
  end

  test "new messages come first, then edits, in one poll" do
    old = post_message
    @after_id = old.id
    poll
    edit(old, "<div>Changed</div>")
    newer = post_message

    body = poll
    assert_equal [ [ newer.id, "new" ], [ old.id, "edited" ] ], body["events"].map { |e| [ e["id"], e["event"] ] }
    assert_equal newer.id, body["newest_id"]
  end

  test "edits in DMs between people, channels the bot is not in, deleted messages and the bot's own never appear" do
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    in_dm = post_message(dm)
    outside = post_message(@outside_channel)
    deleted = post_message
    own = Message.create!(user: @bot.user, channel: @channel, content: "<div>Mine</div>")
    @after_id = own.id
    poll

    edit(in_dm, "<div>Edited DM</div>")
    edit(outside, "<div>Edited outside</div>")
    edit(deleted, "<div>Edited then deleted</div>")
    deleted.update!(deleted_at: Time.current)
    edit(own, "<div>Edited mine</div>", user: @bot.user)

    assert_equal [], poll["events"]
  end

  test "edits in the bot's own DM appear" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    message = post_message(dm)
    @after_id = message.id
    poll

    edit(message, "<div>Edited for the bot</div>")

    assert_equal [ [ message.id, "edited" ] ], poll["events"].map { |e| [ e["id"], e["event"] ] }
  end

  test "edits page oldest first, with has_more, and none repeats" do
    messages = Array.new(PAGE + 2) { post_message }
    @after_id = messages.last.id
    poll
    messages.each { |m| edit(m, "<div>Edited #{m.id}</div>") }

    first = poll
    assert_equal messages.first(PAGE).map(&:id), first["events"].map { |e| e["id"] }
    assert first["has_more"]
    assert_nil first["newest_id"]

    second = poll
    assert_equal messages.last(2).map(&:id), second["events"].map { |e| e["id"] }
    assert_not second["has_more"]

    assert_equal [], poll["events"]
  end

  test "a malformed edits_after is a 400" do
    [ "yesterday", "2026-11-04T10:00:00Z", "2026-11-04T10:00:00Z_x", "nope_1" ].each do |cursor|
      get "/api/v1/bot/events", params: { after_id: @start.id, edits_after: cursor }, headers: auth, as: :json

      assert_response :bad_request
      assert_equal [ "edits_after is invalid" ], response.parsed_body["errors"]
    end
  end
end
