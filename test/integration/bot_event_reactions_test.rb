require "test_helper"

# PCORE-338: with reactions_after, GET /api/v1/bot/events also lists
# reactions people add to or remove from the bot's own messages, once each,
# on a cursor of their own, so an owner can approve with a ✅.
class BotEventReactionsTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("bot-reactions-owner@example.com", "Reactions Owner")
    @member = create_user("bot-reactions-member@example.com", "Reactions Member")
    @organization = create_organization("Bot Reactions Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("reactions-room")
    @outside_channel = create_channel("reactions-outside-room")
    [ @channel, @outside_channel ].each do |channel|
      ChannelMembership.create!(user: @user, channel: channel)
      ChannelMembership.create!(user: @member, channel: channel)
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Reactions bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @start = Message.create!(user: @member, channel: @channel, content: "<div>Before the cursor</div>")
    @bot_message = Message.create!(user: @bot.user, channel: @channel, content: "<div>Ship PCORE-12?</div>")
    @after_id = @bot_message.id
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def react(message, emoji, as: @member, action: nil)
    log_in_as as
    params = { emoji: emoji }
    params[:action] = action if action
    post "/api/v1/channels/#{message.channel_id}/messages/#{message.id}/reactions", params: params, as: :json
    assert_response :success
  end

  def get_events(params)
    get "/api/v1/bot/events", params: { after_id: @after_id }.merge(params), headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  # Polls as a bot would: keeps newest_id and reactions_cursor from each answer
  def poll
    params = {}
    params[:reactions_after] = @reactions_cursor if @reactions_cursor
    body = get_events(params)
    @after_id = body["newest_id"] || @after_id
    @reactions_cursor = body["reactions_cursor"]
    body
  end

  def reaction_events(body)
    body["events"].select { |e| e["event"] == "reaction" }
  end

  test "a person's reaction on the bot's message comes back once, then its removal" do
    first = poll
    assert_equal [], first["events"]
    assert_kind_of Integer, first["reactions_cursor"]

    react(@bot_message, "✅")
    added = poll

    assert_equal 1, added["events"].length
    event = added["events"].first
    assert_equal "reaction", event["event"]
    assert_equal "added", event["action"]
    assert_equal "✅", event["emoji"]
    assert_equal @bot_message.id, event["message_id"]
    assert_equal @channel.id, event["channel_id"]
    assert_nil event["thread_root_id"]
    assert_equal({ "id" => @member.id, "name" => "Reactions Member" }, event["user"])
    assert_match(/\A\d{4}-\d\d-\d\dT[\d:.]+Z\z/, event["reacted_at"])
    assert_equal event["id"], added["reactions_cursor"]
    assert_nil added["newest_id"], "a reaction doesn't move after_id"
    assert_not added["has_more"]

    assert_equal [], poll["events"], "the same reaction never comes back"

    react(@bot_message, "✅", action: "remove")
    removed = poll
    assert_equal [ [ "removed", "✅", @member.id ] ],
      removed["events"].map { |e| [ e["action"], e["emoji"], e["user"]["id"] ] }

    # The DELETE route logs a removal too
    react(@bot_message, "👀")
    log_in_as @member
    delete "/api/v1/channels/#{@channel.id}/messages/#{@bot_message.id}/reactions/#{CGI.escape("👀")}", as: :json
    assert_response :success
    assert_equal [ "added", "removed" ], reaction_events(poll).map { |e| e["action"] }
  end

  test "reactions on other people's messages, the bot's own reactions and repeats don't appear" do
    poll
    react(@start, "✅")

    # The bot reacting to its own message
    post "/api/v1/channels/#{@channel.id}/messages/#{@bot_message.id}/reactions",
      params: { emoji: "🤖" }, headers: auth, as: :json
    assert_response :success

    # An "add" that's already there changes nothing
    react(@bot_message, "👍")
    react(@bot_message, "👍", action: "add")

    assert_equal [ "👍" ], poll["events"].map { |e| e["emoji"] }
    assert_equal [], poll["events"]
  end

  test "reactions in channels the bot left or on deleted messages drop out" do
    outside = Message.create!(user: @bot.user, channel: @outside_channel, content: "<div>Before leaving</div>")
    deleted = Message.create!(user: @bot.user, channel: @channel, content: "<div>Gone</div>")
    poll

    react(outside, "✅")
    react(deleted, "✅")
    deleted.update!(deleted_at: Time.current)

    assert_equal [], poll["events"]
  end

  test "a reaction on the bot's reply in a thread carries the thread" do
    reply = Message.create!(user: @bot.user, channel: @channel, thread_root_id: @start.id, content: "<div>On it</div>")
    poll

    react(reply, "✅")

    assert_equal [ [ reply.id, @start.id ] ], poll["events"].map { |e| [ e["message_id"], e["thread_root_id"] ] }
  end

  test "new messages come first, and after_id keeps paging with reactions" do
    poll
    react(@bot_message, "✅")
    message = Message.create!(user: @member, channel: @channel, content: "<div>Also this</div>")

    body = poll
    assert_equal [ [ "new", message.id ], [ "reaction", @bot_message.id ] ],
      body["events"].map { |e| [ e["event"], e["message_id"] || e["id"] ] }
    assert_equal message.id, body["newest_id"]
    assert_equal message.id, @after_id

    later = Message.create!(user: @member, channel: @channel, content: "<div>Later</div>")
    assert_equal [ later.id ], poll["events"].map { |e| e["id"] }
  end

  test "reactions page oldest first, with has_more, and none repeats" do
    poll
    emojis = Array.new(PAGE + 2) { |i| "e#{i}" }
    emojis.each { |emoji| react(@bot_message, emoji) }

    first = poll
    assert_equal emojis.first(PAGE), first["events"].map { |e| e["emoji"] }
    assert first["has_more"]
    assert_nil first["newest_id"]

    second = poll
    assert_equal emojis.last(2), second["events"].map { |e| e["emoji"] }
    assert_not second["has_more"]

    assert_equal [], poll["events"]
  end

  test "limit sizes the reactions page too (PCORE-339)" do
    poll
    %w[a b c].each { |emoji| react(@bot_message, emoji) }

    body = get_events(reactions_after: @reactions_cursor, limit: 2)
    assert_equal %w[a b], body["events"].map { |e| e["emoji"] }
    assert body["has_more"]
    assert_equal %w[c], get_events(reactions_after: body["reactions_cursor"], limit: 2)["events"].map { |e| e["emoji"] }
  end

  test "without reactions_after the feed has no reactions, and the first cursor skips older ones" do
    react(@bot_message, "✅")

    plain = get_events({})
    assert_equal [], plain["events"]
    assert_equal ReactionEvent.maximum(:id), plain["reactions_cursor"]

    @reactions_cursor = plain["reactions_cursor"]
    assert_equal [], poll["events"]

    # reactions_after=0 starts from the oldest
    assert_equal [ "✅" ], get_events(reactions_after: 0)["events"].map { |e| e["emoji"] }
  end

  test "a malformed reactions_after is a 400" do
    [ "yesterday", "-1", "1.5", "2026-11-04T10:00:00Z_1" ].each do |cursor|
      get "/api/v1/bot/events", params: { after_id: @after_id, reactions_after: cursor }, headers: auth, as: :json

      assert_response :bad_request
      assert_equal [ "reactions_after is invalid" ], response.parsed_body["errors"]
    end
  end

  test "deleting a message or an account deletes its reaction events" do
    other = Message.create!(user: @bot.user, channel: @channel, content: "<div>Another</div>")
    react(@bot_message, "✅")
    react(other, "✅")
    react(other, "👀", as: @user)
    assert_equal 3, ReactionEvent.count

    result = MessageDeletionService.delete(message: @bot_message, user: @user, organization: @organization)
    assert result.success
    assert_equal [ other.id ], ReactionEvent.distinct.pluck(:message_id)

    @member.reload.anonymize!
    assert_equal [ @user.id ], ReactionEvent.pluck(:user_id)

    other.destroy!
    assert_equal 0, ReactionEvent.count
  end

  test "destroying a user deletes their reaction events" do
    react(@bot_message, "✅")
    assert_difference -> { ReactionEvent.count }, -1 do
      Reaction.where(user: @member).delete_all
      @member.destroy!
    end
  end

  test "reactions on people's messages aren't logged" do
    assert_no_difference -> { ReactionEvent.count } do
      react(@start, "✅")
      react(@start, "✅")
    end
  end
end
