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

    # 6. Read the thread.
    replies = api(:get, "#{base}/thread")["replies"]
    assert_equal [ reply_id ], replies.map { |reply| reply["id"] }

    # 7. Edit the bot's own reply.
    edited = api(:patch, "/channels/#{event["channel_id"]}/messages/#{reply_id}",
      { message: { content: "Done. This thread has #{replies.length} replies." } })["message"]
    assert_equal reply_id, edited["id"]
    assert_equal true, edited["edited"]
    assert_includes Message.find(reply_id).content.to_plain_text, "Done. This thread has 1 replies."

    # An empty page keeps the old cursor: newest_id is null.
    page = api(:get, "/bot/events?after_id=#{page["newest_id"]}")
    assert_empty page["events"]
    assert_nil page["newest_id"]
    assert_equal false, page["has_more"]
  end

  test "the script uses exactly the requests and fields checked above" do
    script = SCRIPT.read
    [
      "api GET /bot", ".bot.name", ".bot.user_id",
      "/channels/$CHANNEL_ID/messages?limit=1", ".messages[-1].id",
      "/bot/events?after_id=$cursor", ".events[]", ".mentions_bot", ".channel_id", ".id",
      "api POST \"$base/reactions\" '{\"emoji\": \"👀\", \"action\": \"add\"}'", "api POST \"$base/replies\"", "Idempotency-Key: reply-to-$id", ".message.id",
      "api GET \"$base/thread\"", ".replies | length",
      "api PATCH \"/channels/$channel/messages/$reply_id\"", ".message.edited",
      ".newest_id", ".has_more"
    ].each { |snippet| assert_includes script, snippet }
    assert File.executable?(SCRIPT), "bot-loop.sh should be executable"
  end

  test "docs/bots-api.md links the script" do
    docs = Rails.root.join("docs/bots-api.md").read
    assert_includes docs, "## Quick start: an agent loop"
    assert_includes docs, "(examples/bot-loop.sh)"
  end
end
