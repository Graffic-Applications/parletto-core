require "test_helper"

# With a bot token, the documents under a channel's Docs tab and their
# comment threads work in a channel the bot is in, as for any member: the bot
# writes a document (in Markdown if it likes), people comment on its text,
# the bot hears of each comment in GET /api/v1/bot/events
# (document_comments_after) and answers in the thread.
class BotDocumentsApiTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("bot-docs-owner@example.com", "Dana Owner")
    @organization = create_organization("Bot Docs Org")
    @channel = create_channel("bot-docs-room")
    @other_channel = create_channel("bot-docs-other-room")
    @user.ensure_membership_in(@channel)
    @user.ensure_membership_in(@other_channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Docs bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
  end

  def auth(extra = {})
    { "Authorization" => "Bearer #{@bot.token}" }.merge(extra)
  end

  def documents_path(channel = @channel)
    "/api/v1/channels/#{channel.id}/documents"
  end

  def comments_path(document, suffix = "")
    "/api/v1/channels/#{document.channel_id}/documents/#{document.id}/comments#{suffix}"
  end

  def bot_create(channel: @channel, headers: {}, **params)
    post documents_path(channel), params: params, headers: auth(headers), as: :json
    response.parsed_body["document"]
  end

  # A person's comment on +quote+, through the people API
  def person_comments(document, quote, body)
    get "/api/v1/channels/#{document.channel_id}/documents/#{document.id}", as: :json
    text = Nokogiri::HTML5.fragment(response.parsed_body["document"]["body"]).text
    start = DocumentText.utf16_length(text[0...text.index(quote)])
    post comments_path(document), params: { quoted_text: quote, start_offset: start,
      end_offset: start + DocumentText.utf16_length(quote), body: body }, as: :json
    assert_response :created
    response.parsed_body["thread"]
  end

  def bot_events(params = {})
    get "/api/v1/bot/events", params: { after_id: 0 }.merge(params), headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  def comment_events(body)
    body["events"].select { |event| event["event"].to_s.start_with?("document.comment.") }
  end

  def document_url(document, thread_id)
    "http://www.example.com/organizations/#{@organization.id}/channels/#{document.channel_id}" \
      "?tab=docs&doc=#{document.id}&comment=#{thread_id}#comment-#{thread_id}"
  end

  test "a bot writes a document, a person comments, the bot hears of it and replies, and the person is notified" do
    cursor = bot_events["document_comments_cursor"]
    assert_equal 0, cursor

    created = bot_create(title: "Release plan", body_markdown: "# Release plan\n\nWe ship the **beta** in May.\n\n- QA\n- Docs",
      headers: {})
    assert_response :created
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal [ "Release plan", 1, { "id" => @bot.user.id, "name" => "Docs bot" } ],
      created.values_at("title", "version", "created_by")
    assert_includes created["body"], "<h1>Release plan</h1>"
    assert_includes created["body"], "We ship the <strong>beta</strong> in May."
    assert_equal %w[QA Docs], Nokogiri::HTML5.fragment(created["body"]).css("ul > li").map(&:text)
    # A retry with the same key makes no second document (the test cache
    # keeps nothing, so a real one for this)
    Rails.stub(:cache, ActiveSupport::Cache::MemoryStore.new) do
      2.times { bot_create(title: "Retried", headers: { "Idempotency-Key" => "plan-2" }) }
    end
    assert_equal "true", response.headers["Idempotent-Replayed"]
    assert_equal 1, @channel.documents.where(title: "Retried").count
    @channel.documents.where(title: "Retried").destroy_all
    document = @channel.documents.sole

    log_in_as @user
    thread = person_comments(document, "We ship the beta in May.", "Is May realistic, @Docs bot?")

    body = bot_events(document_comments_after: cursor)
    events = comment_events(body)
    comment = DocumentComment.find(thread["comments"].first["id"])
    assert_equal [ {
      "event" => "document.comment.created",
      "document_id" => document.id,
      "document_title" => "Release plan",
      "channel_id" => @channel.id,
      "thread_id" => thread["id"],
      "comment_id" => comment.id,
      "quoted_text" => "We ship the beta in May.",
      "text" => "Is May realistic, @Docs bot?",
      "author" => { "id" => @user.id, "name" => "Dana Owner" },
      "url" => document_url(document, thread["id"]),
      "created_at" => comment.created_at.iso8601(6)
    } ], events
    cursor = body["document_comments_cursor"]
    assert_equal comment.id, cursor

    # The bot reads the thread and replies in it
    get comments_path(document), headers: auth, as: :json
    assert_response :success
    assert_equal [ thread["id"] ], response.parsed_body["threads"].map { |t| t["id"] }

    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      post comments_path(document, "/#{thread['id']}/replies"), params: { body: "Yes: QA starts Monday." },
        headers: auth("Idempotency-Key" => "reply-1"), as: :json
    end
    assert_response :created
    assert_equal [ "Dana Owner", "Docs bot" ], response.parsed_body["thread"]["comments"].map { |c| c["author"]["name"] }
    notification = broadcasts.find { |b| b[:payload][:type] == "document_comment_notification" }
    assert_equal @user, notification[:user]
    assert_equal [ "replied", "Docs bot", "Yes: QA starts Monday.", document.id ],
      notification[:payload].values_at(:kind, :sender_name, :preview, :document_id)

    # Its own reply isn't an event; the person's next reply is
    assert_empty comment_events(bot_events(document_comments_after: cursor))
    post comments_path(document, "/#{thread['id']}/replies"), params: { body: "Great, thanks" }, as: :json
    assert_response :created
    events = comment_events(bot_events(document_comments_after: cursor))
    assert_equal [ [ "document.comment.replied", thread["id"], "Great, thanks", "We ship the beta in May." ] ],
      events.map { |e| e.values_at("event", "thread_id", "text", "quoted_text") }

    # And the bot resolves the thread
    patch comments_path(document, "/#{thread['id']}"), params: { resolved: true }, headers: auth, as: :json
    assert_response :success
    assert_equal [ true, "Docs bot" ], [ response.parsed_body["thread"]["resolved"], response.parsed_body["thread"]["resolved_by"]["name"] ]
  end

  test "a bot lists, reads, saves against a version, reads the history of and deletes a document" do
    created = bot_create(title: "Runbook", body: "<div>Step one</div>")
    id = created["id"]

    get documents_path, headers: auth, as: :json
    assert_response :success
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal [ [ id, "Runbook" ] ], response.parsed_body["documents"].map { |d| d.values_at("id", "title") }

    put "#{documents_path}/#{id}", params: { body_markdown: "Step *two*", version: 1 }, headers: auth, as: :json
    assert_response :success
    assert_equal 2, response.parsed_body.dig("document", "version")
    assert_includes response.parsed_body.dig("document", "body"), "Step <em>two</em>"

    # A save from an old version is a 409 with the document as it is now
    put "#{documents_path}/#{id}", params: { body: "<div>Lost</div>", version: 1 }, headers: auth, as: :json
    assert_response :conflict
    assert_equal({ "success" => false, "errors" => [ "Someone else saved this document since you started editing" ] },
      response.parsed_body)

    get "#{documents_path}/#{id}/revisions", headers: auth, as: :json
    assert_response :success
    revisions = response.parsed_body["revisions"]
    assert_equal [ 2, 1 ], revisions.map { |r| r["version"] }
    get "#{documents_path}/#{id}/revisions/#{revisions.last['id']}", headers: auth, as: :json
    assert_response :success
    assert_includes response.parsed_body.dig("revision", "body"), "Step one"

    delete "#{documents_path}/#{id}", headers: auth, as: :json
    assert_response :success
    assert_not ChannelDocument.exists?(id)
  end

  test "body and body_markdown together, or markdown that isn't text, are refused" do
    bot_create(title: "Both", body: "<div>a</div>", body_markdown: "a")
    assert_response :unprocessable_entity
    assert_equal [ "send body or body_markdown, not both" ], response.parsed_body["errors"]
    bot_create(title: "List", body_markdown: [ "a" ])
    assert_response :unprocessable_entity
    bot_create(title: "Long", body_markdown: "a" * (ChannelDocument::MAX_BODY_BYTES + 1))
    assert_response :unprocessable_entity
    assert_equal 0, ChannelDocument.count
  end

  test "a channel the bot isn't in is a 404, an archived one is read-only, and deleting a comment stays people-only" do
    bot_create(title: "Elsewhere", channel: @other_channel)
    assert_response :not_found
    other = ChannelDocument.create_for!(channel: @other_channel, user: @user, title: "Theirs", body: "<div>Hi</div>")
    get comments_path(other), headers: auth, as: :json
    assert_response :not_found

    document = ChannelDocument.create_for!(channel: @channel, user: @user, title: "Ours", body: "<div>Hello there</div>")
    log_in_as @user
    thread = person_comments(document, "Hello", "Hi")
    delete comments_path(document, "/#{thread['id']}/comments/#{thread['comments'].first['id']}"), headers: auth, as: :json
    assert_response :forbidden

    @channel.update!(archived_at: Time.current)
    get "#{documents_path}/#{document.id}", headers: auth, as: :json
    assert_response :success
    post comments_path(document, "/#{thread['id']}/replies"), params: { body: "Late" }, headers: auth, as: :json
    assert_response :forbidden
  end

  test "comment events cover only the bot's channels and come in pages" do
    first = bot_events
    assert_equal 0, first["document_comments_cursor"]
    get "/api/v1/bot/events", params: { after_id: 0, document_comments_after: "x" }, headers: auth, as: :json
    assert_response :bad_request

    ours = ChannelDocument.create_for!(channel: @channel, user: @user, title: "Ours", body: "<div>One two three</div>")
    theirs = ChannelDocument.create_for!(channel: @other_channel, user: @user, title: "Theirs", body: "<div>One two three</div>")
    log_in_as @user
    person_comments(theirs, "One", "Not for the bot")
    %w[One two three].each { |word| person_comments(ours, word, "About #{word}") }

    body = bot_events(document_comments_after: 0, limit: 2)
    assert_equal [ "About One", "About two" ], comment_events(body).map { |e| e["text"] }
    assert body["has_more"]
    body = bot_events(document_comments_after: body["document_comments_cursor"], limit: 2)
    assert_equal [ "About three" ], comment_events(body).map { |e| e["text"] }

    # Without a cursor the feed starts at the newest comment: no backlog
    @bot.user.ensure_membership_in(@other_channel)
    assert_equal DocumentComment.maximum(:id), bot_events["document_comments_cursor"]
  end

  test "a long poll on document_comments_after answers when a comment arrives" do
    document = ChannelDocument.create_for!(channel: @channel, user: @user, title: "Plan", body: "<div>Ship it</div>")
    cursor = bot_events["document_comments_cursor"]
    pauses = 0
    arrive = lambda do |_seconds|
      pauses += 1
      next unless pauses == 2

      thread = DocumentCommentThread.create!(channel_document: document, author: @user, quoted_text: "Ship",
        start_offset: 0, end_offset: 4)
      thread.comments.create!(author: @user, body: "When?")
    end

    Api::V1::BotEventsController.stub(:pause, arrive) do
      get "/api/v1/bot/events", params: { after_id: Message.maximum(:id).to_i, document_comments_after: cursor, wait: 25 },
        headers: auth, as: :json
    end
    assert_response :success
    assert_equal [ "When?" ], comment_events(response.parsed_body).map { |e| e["text"] }
    assert_equal 2, pauses
  end
end
