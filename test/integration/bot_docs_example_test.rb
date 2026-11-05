require "test_helper"

# PCORE-321: docs/examples/bot-loop.sh, the "Quick start: an agent loop" in
# docs/bots-api.md, runs these requests in this order. Each assertion is a
# field the script reads, so renaming one breaks this test before the docs
# go stale.
class BotDocsExampleTest < ActionDispatch::IntegrationTest
  SCRIPT = Rails.root.join("docs/examples/bot-loop.sh")

  def setup
    @created_objects = []
    @user = create_user("bot-docs-owner@example.com", "Docs Owner")
    @member = create_user("bot-docs-member@example.com", "Docs Member")
    @organization = create_organization("Bot Docs Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("docs-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Docs bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
  end

  def api(method, path, body = nil, headers = {})
    send(method, "/api/v1#{path}",
      params: body&.to_json,
      headers: { "Authorization" => "Bearer #{@bot.token}", "Accept" => "application/json" }
        .merge(body ? { "Content-Type" => "application/json" } : {})
        .merge(headers))
    assert_response :success, "#{method.upcase} #{path}"
    response.parsed_body
  end

  test "the agent loop's requests answer the fields it reads" do
    # 1. Who am I?
    me = api(:get, "/bot")
    assert_equal "Docs bot", me["bot"]["name"]
    assert_equal @bot.user.id, me["bot"]["user_id"]

    # 2. Start the cursor at the newest message in the channel.
    newest = Message.create!(user: @member, channel: @channel, content: "<div>Before the bot starts</div>")
    cursor = api(:get, "/channels/#{@channel.id}/messages?limit=1")["messages"].last["id"]
    assert_equal newest.id, cursor

    # 3. Read the event feed.
    Message.create!(user: @member, channel: @channel, content: "<div>Not for the bot</div>")
    # A person posts the mention, so it is recorded as one.
    log_in_as @member
    post "/api/v1/channels/#{@channel.id}/messages", as: :json,
      params: { message: { content: "<div><span class=\"mention\">@Docs bot</span> how many replies?</div>" } }
    assert_response :success
    mention = Message.find(response.parsed_body["message"]["id"])
    page = api(:get, "/bot/events?after_id=#{cursor}")
    events = page["events"].select { |event| event["mentions_bot"] }
    assert_equal [ mention.id ], events.map { |event| event["id"] }
    event = events.first
    assert_equal @channel.id, event["channel_id"]
    assert_equal mention.id, page["newest_id"]
    assert_equal false, page["has_more"]
    base = "/channels/#{event["channel_id"]}/messages/#{event["id"]}"

    # 4. React. Sent twice, as a retry would be: "add" keeps one reaction.
    2.times { assert_equal "added", api(:post, "#{base}/reactions", { emoji: "👀", action: "add" })["action"] }
    assert_equal [ "👀" ], mention.reload.reactions.map(&:emoji)

    # 5. Reply in the thread, with an Idempotency-Key.
    reply_id = api(:post, "#{base}/replies", { message: { content: "On it…" } },
      { "Idempotency-Key" => "reply-to-#{event["id"]}" })["message"]["id"]
    assert_equal mention.id, Message.find(reply_id).thread_root_id
    assert_equal @bot.user, Message.find(reply_id).user

    # 6. Read the thread's replies the bot hasn't read yet: none, so after_id=0.
    thread = api(:get, "#{base}/thread?after_id=0&limit=100")
    assert_equal [ reply_id ], thread["replies"].map { |reply| reply["id"] }
    assert_equal reply_id, thread["newest_id"]
    assert_equal false, thread["has_more"]

    # 7. Edit the bot's own reply.
    edited = api(:patch, "/channels/#{event["channel_id"]}/messages/#{reply_id}",
      { message: { content: "Done. I read #{thread["replies"].length} new replies." } })["message"]
    assert_equal reply_id, edited["id"]
    assert_equal true, edited["edited"]
    assert_includes Message.find(reply_id).content.to_plain_text, "Done. I read 1 new replies."

    # An empty page keeps the old cursor: newest_id is null.
    page = api(:get, "/bot/events?after_id=#{page["newest_id"]}")
    assert_empty page["events"]
    assert_nil page["newest_id"]
    assert_equal false, page["has_more"]
  end

  # A person's own requests, with their session instead of the bot's token
  def as_member(method, path, body = nil)
    send(method, "/api/v1#{path}", params: body, as: :json)
    assert_response :success, "#{method.upcase} #{path} as the member"
    response.parsed_body
  end

  # PCORE-343: "Following your channels". The script keeps every cursor in its
  # state and passes it back; each one has to round-trip.
  test "following your channels: each cursor the feed answers comes back on the next poll" do
    log_in_as @member
    mention_html = "<div><span class=\"mention\">@Docs bot</span> deploy staging</div>"
    start = Message.create!(user: @member, channel: @channel, content: "<div>Before the bot starts</div>")
    state = { after_id: api(:get, "/channels/#{@channel.id}/messages?limit=1")["messages"].last["id"], threads: {} }
    assert_equal start.id, state[:after_id]

    poll = lambda do
      query = "after_id=#{state[:after_id]}"
      query += "&edits_after=#{CGI.escape(state[:edits_after])}" if state[:edits_after]
      query += "&deletions_after=#{CGI.escape(state[:deletions_after])}" if state[:deletions_after]
      query += "&reactions_after=#{state[:reactions_after]}" if state[:reactions_after]
      page = api(:get, "/bot/events?#{query}")
      state[:after_id] = page["newest_id"] || state[:after_id]
      state[:edits_after] = page["edits_cursor"]
      state[:deletions_after] = page["deletions_cursor"]
      state[:reactions_after] = page["reactions_cursor"]
      page
    end
    catch_up = lambda do |channel, root|
      seen = state[:threads][root] || 0
      thread = api(:get, "/channels/#{channel}/messages/#{root}/thread?after_id=#{seen}&limit=100")
      state[:threads][root] = thread["newest_id"] || seen
      assert_equal false, thread["has_more"]
      thread["replies"].map { |reply| reply["id"] }
    end

    # 3. The first poll has only after_id. Its answer starts the other three cursors.
    first = poll.call
    assert_empty first["events"]
    assert_nil first["newest_id"]
    assert_match(/\A\S+Z_0\z/, first["edits_cursor"])
    assert_match(/\A\S+Z_0\z/, first["deletions_cursor"])
    assert_kind_of Integer, first["reactions_cursor"]

    # A mention and a message that isn't for the bot
    other = as_member(:post, "/channels/#{@channel.id}/messages", { message: { content: "<div>Lunch?</div>" } })["message"]
    mention = as_member(:post, "/channels/#{@channel.id}/messages", { message: { content: mention_html } })["message"]
    page = poll.call
    assert_equal [ [ other["id"], "new", false ], [ mention["id"], "new", true ] ],
      page["events"].map { |e| [ e["id"], e["event"], e["mentions_bot"] ] }
    assert_equal mention["id"], state[:after_id]
    event = page["events"].last
    root = event["thread_root_id"] || event["id"]
    base = "/channels/#{event["channel_id"]}/messages/#{event["id"]}"

    # 4.–7. Answer it, reading the thread from the start
    api(:post, "#{base}/reactions", { emoji: "👀", action: "add" })
    reply_id = api(:post, "#{base}/replies", { message: { content: "On it…" } },
      { "Idempotency-Key" => "reply-to-#{event["id"]}" })["message"]["id"]
    assert_equal [ reply_id ], catch_up.call(event["channel_id"], root)
    assert_equal reply_id, state[:threads][root]

    # The member reacts ✅ to the bot's reply, answers in the thread, edits
    # the instruction and deletes the message that wasn't for the bot.
    as_member(:post, "/channels/#{@channel.id}/messages/#{reply_id}/reactions", { emoji: "✅", action: "add" })
    follow_up = as_member(:post, "/channels/#{@channel.id}/messages/#{mention["id"]}/replies",
      { message: { content: "<div>Use the blue cluster</div>" } })["message"]
    as_member(:patch, "/channels/#{@channel.id}/messages/#{mention["id"]}",
      { message: { content: mention_html.sub("staging", "production") } })
    as_member(:delete, "/channels/#{@channel.id}/messages/#{other["id"]}")

    page = poll.call
    assert_equal [ [ "new", follow_up["id"] ], [ "edited", mention["id"] ], [ "deleted", other["id"] ], [ "reaction", reply_id ] ],
      page["events"].map { |e| [ e["event"], e["message_id"] || e["id"] ] }
    assert_equal false, page["has_more"]
    assert_equal follow_up["id"], state[:after_id]
    new_reply, edit, deletion, reaction = page["events"]
    assert_equal mention["id"], new_reply["thread_root_id"]

    # 8. The edit: still a mention, with its time, and last_reply_id ahead of
    # the bot's thread cursor, so the bot reads only the reply it hasn't read.
    assert_equal true, edit["mentions_bot"]
    assert_nil edit["thread_root_id"]
    assert_includes edit["content"], "deploy production"
    assert_equal Message.find(mention["id"]).edited_at.iso8601(6), edit["edited_at"]
    assert_equal follow_up["id"], edit["last_reply_id"]
    assert_not_equal state[:threads][mention["id"]], edit["last_reply_id"]
    assert_equal [ follow_up["id"] ], catch_up.call(edit["channel_id"], mention["id"])
    assert_equal edit["last_reply_id"], state[:threads][mention["id"]]
    key = { "Idempotency-Key" => "edit-#{edit["id"]}-#{edit["edited_at"]}" }
    body = { message: { content: "Saw your edit. 1 new replies since I last looked." } }
    # Tests use a null cache; Idempotency-Keys need a real one.
    answers = Rails.stub(:cache, ActiveSupport::Cache::MemoryStore.new) do
      2.times.map { api(:post, "/channels/#{edit["channel_id"]}/messages/#{edit["id"]}/replies", body, key)["message"]["id"] }
    end
    assert_equal 1, answers.uniq.length, "a retry of the same edit's answer posts it once"

    # 9. The deletion: which message, never what it said
    assert_equal @channel.id, deletion["channel_id"]
    assert_not deletion.key?("content")

    # 10. The reaction, on the bot's own reply
    assert_equal [ "added", "✅", @member.id ], reaction.values_at("action", "emoji").push(reaction["user"]["id"])
    assert_equal mention["id"], reaction["thread_root_id"]

    # 11. Each cursor came back moved, so nothing above comes back again. The
    # bot's own answer to the edit isn't in its feed either.
    page = poll.call
    assert_empty page["events"]
    assert_nil page["newest_id"]
    assert_equal follow_up["id"], state[:after_id]
    assert_equal reaction["id"], state[:reactions_after]
  end

  test "the script uses exactly the requests and fields checked above" do
    script = SCRIPT.read
    [
      "api GET /bot", ".bot.name", ".bot.user_id",
      "/channels/$CHANNEL_ID/messages?limit=1", ".messages[-1].id",
      "api GET \"/bot/events?$query\"", "\"after_id=\\(.after_id)\"",
      "&edits_after=\\(.edits_after | @uri)", "&deletions_after=\\(.deletions_after | @uri)", "&reactions_after=\\(.reactions_after)",
      ".events[]", ".event", "new)", "edited)", "deleted)", "reaction)",
      ".mentions_bot", ".channel_id", ".id", ".thread_root_id // .id",
      "api POST \"$base/reactions\" '{\"emoji\": \"👀\", \"action\": \"add\"}'", "api POST \"$base/replies\"", "Idempotency-Key: reply-to-$id", ".message.id",
      "/thread?after_id=$seen&limit=100", ".replies | length", "$t.newest_id // $s", ".threads[$r] // 0",
      "api PATCH \"/channels/$channel/messages/$reply_id\"", ".message.edited",
      ".thread_root_id == null and (.last_reply_id // 0) == $s", "Idempotency-Key: edit-$id-", ".edited_at",
      "del(.threads[$r])", ".emoji == \"✅\"", ".user.name", ".action", ".message_id",
      ".after_id = ($p.newest_id // .after_id)", ".edits_after = $p.edits_cursor",
      ".deletions_after = $p.deletions_cursor", ".reactions_after = $p.reactions_cursor", ".has_more"
    ].each { |snippet| assert_includes script, snippet }
    assert File.executable?(SCRIPT), "bot-loop.sh should be executable"
  end

  test "docs/bots-api.md links the script" do
    docs = Rails.root.join("docs/bots-api.md").read
    assert_includes docs, "## Quick start: an agent loop"
    assert_includes docs, "(examples/bot-loop.sh)"
    assert_includes docs, "## Following your channels"
    assert_includes docs, "(#following-your-channels)"
  end
end
