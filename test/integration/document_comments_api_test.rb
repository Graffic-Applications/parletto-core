require "test_helper"
require "test_helpers/web_push_test_helper"

# Comments anchored to a channel document's text:
# /api/v1/channels/:channel_id/documents/:document_id/comments(/:thread_id(/replies|/comments/:id)).
# Read by anyone who can see the channel, written by its members; each
# change goes to the channel as "document_comment", and a new comment
# notifies the document's creator and last editor, the thread's people and
# whoever it mentions, never its author.
class DocumentCommentsApiTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper
  include WebPushTestHelper

  def setup
    @created_objects = []
    @writer = create_user("comments-api-writer@example.com", "Wren Writer")
    # create_channel makes @user the channel's creator
    @user = @writer
    @reader = create_user("comments-api-reader@example.com", "Ray Reader")
    @third = create_user("comments-api-third@example.com", "Tess Third")
    @outsider = create_user("comments-api-outsider@example.com", "Otto Outsider")
    @organization = create_organization("Comments Api Org")
    [ @reader, @third, @outsider ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @channel = create_channel("comments-api-room")
    [ @writer, @reader, @third ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    @document = ChannelDocument.create_for!(channel: @channel, user: @writer, title: "Launch plan",
      body: "<div>We ship the beta in May. Marketing follows in June.</div>")
  end

  def path(suffix = "")
    "/api/v1/channels/#{@channel.id}/documents/#{@document.id}/comments#{suffix}"
  end

  # Where +quote+ starts in the document's text as the browser reads it:
  # the textContent of the body the API hands out
  def offset_of(quote)
    get "/api/v1/channels/#{@channel.id}/documents/#{@document.id}", as: :json
    text = Nokogiri::HTML5.fragment(response.parsed_body["document"]["body"]).text
    DocumentText.utf16_length(text[0...text.index(quote)])
  end

  def comment_on(quote, body: "Is May realistic?")
    start = offset_of(quote)
    post path, params: { quoted_text: quote, start_offset: start, end_offset: start + quote.length, body: body }, as: :json
    response.parsed_body["thread"]
  end

  def capture_broadcasts(&block)
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }, &block)
    broadcasts
  end

  def notified(broadcasts)
    broadcasts.select { |b| b[:payload][:type] == "document_comment_notification" }
  end

  test "a member comments on a sentence: the thread is anchored, the channel hears of it and the document's author is notified" do
    log_in_as @reader
    thread = nil
    broadcasts = capture_broadcasts { thread = comment_on("We ship the beta in May.") }

    assert_response :created
    created = response.parsed_body["thread"]
    start = offset_of("We ship the beta in May.")
    assert_equal [ "We ship the beta in May.", start, start + 24, true, false ],
      created.values_at("quoted_text", "start_offset", "end_offset", "anchored", "resolved")
    assert_equal [ [ "Is May realistic?", "Ray Reader", true ] ],
      created["comments"].map { |c| [ c["body"], c["author"]["name"], c["can_delete"] ] }
    assert_includes @document.stored_body_html, %(<mark data-comment-id="#{thread['id']}">We ship the beta in May.</mark>)

    channel_events = broadcasts.select { |b| b[:payload][:type] == "document_comment" }
    # Its members, as for a document_update (Channel#broadcast_to_recipients)
    assert_equal @channel.broadcast_recipients.pluck(:id).sort, channel_events.map { |b| b[:user].id }.sort
    assert_includes channel_events.map { |b| b[:user] }, @third
    assert_equal({ type: "document_comment", channel_id: @channel.id, document_id: @document.id,
      thread_id: thread["id"], kind: "created" }, channel_events.first[:payload])

    notifications = notified(broadcasts)
    assert_equal [ @writer ], notifications.map { |b| b[:user] }
    payload = notifications.first[:payload]
    assert_equal [ "created", "Ray Reader", "Launch plan", "Is May realistic?", false ],
      payload.values_at(:kind, :sender_name, :document_title, :preview, :is_mention)
    assert_enqueued_jobs 1, only: DocumentCommentPushJob
  end

  test "the document's body and the old canvas API never show the marks" do
    log_in_as @reader
    comment_on("the beta")

    get "/api/v1/channels/#{@channel.id}/documents/#{@document.id}", as: :json
    assert_not_includes response.parsed_body["document"]["body"], "<mark"
    assert_includes response.parsed_body["document"]["body"], "We ship the beta in May."
    get "/api/v1/channels/#{@channel.id}/canvas", as: :json
    assert_not_includes response.parsed_body["canvas"]["body"], "<mark"
  end

  test "a quote that isn't in the document, a missing body or bad offsets are refused" do
    log_in_as @reader
    post path, params: { quoted_text: "Not there", start_offset: 0, end_offset: 9, body: "Hm" }, as: :json
    assert_response :unprocessable_entity
    post path, params: { quoted_text: "the beta", start_offset: 0, end_offset: 8, body: "  " }, as: :json
    assert_response :unprocessable_entity
    post path, params: { quoted_text: "the beta", start_offset: 8, end_offset: 8, body: "Hm" }, as: :json
    assert_response :unprocessable_entity
    post path, params: { quoted_text: "the beta", start_offset: 0, end_offset: 8, body: "x" * 4001 }, as: :json
    assert_response :unprocessable_entity
    assert_equal 0, DocumentCommentThread.count
  end

  test "a reply notifies the thread's people and the document's author but not its own author, and a mention reaches anyone in the channel" do
    log_in_as @reader
    thread = comment_on("the beta")
    log_in_as @writer

    broadcasts = capture_broadcasts do
      post path("/#{thread['id']}/replies"), params: { body: "Yes, @Tess Third can confirm" }, as: :json
    end

    assert_response :created
    assert_equal [ "Is May realistic?", "Yes, @Tess Third can confirm" ],
      response.parsed_body["thread"]["comments"].map { |c| c["body"] }
    notifications = notified(broadcasts).to_h { |b| [ b[:user], b[:payload] ] }
    assert_equal [ @reader, @third ].sort_by(&:id), notifications.keys.sort_by(&:id)
    assert_equal [ "replied", false ], notifications[@reader].values_at(:kind, :is_mention)
    assert_equal [ "replied", true ], notifications[@third].values_at(:kind, :is_mention)
    assert_equal "replied", broadcasts.find { |b| b[:payload][:type] == "document_comment" }[:payload][:kind]
  end

  test "resolving hides a thread unless resolved=true, and reopening brings it back" do
    log_in_as @reader
    first = comment_on("the beta")
    comment_on("Marketing follows", body: "Which week?")

    get path, as: :json
    assert_equal [ "Marketing follows", "the beta" ], response.parsed_body["threads"].map { |t| t["quoted_text"] }

    patch path("/#{first['id']}"), params: { resolved: true }, as: :json
    assert_response :success
    assert_equal [ true, "Ray Reader" ], response.parsed_body["thread"].then { |t| [ t["resolved"], t["resolved_by"]["name"] ] }

    get path, as: :json
    assert_equal [ "Marketing follows" ], response.parsed_body["threads"].map { |t| t["quoted_text"] }
    get path, params: { resolved: true }, as: :json
    assert_equal [ "Marketing follows", "the beta" ], response.parsed_body["threads"].map { |t| t["quoted_text"] }

    patch path("/#{first['id']}"), params: { resolved: false }, as: :json
    assert_not response.parsed_body["thread"]["resolved"]
    patch path("/#{first['id']}"), params: {}, as: :json
    assert_response :unprocessable_entity
  end

  test "an edit that removes the quote leaves the thread unanchored with its quote" do
    log_in_as @reader
    thread = comment_on("Marketing follows")
    @document.save_edit!(user: @writer, base_version: 1, body: "<div>We ship the beta in May.</div>")

    get path, as: :json
    listed = response.parsed_body["threads"].sole
    assert_equal [ thread["id"], "Marketing follows", false ], listed.values_at("id", "quoted_text", "anchored")
  end

  test "people delete their own comments, the channel's creator anyone's, and a thread goes with its last one" do
    log_in_as @reader
    thread = comment_on("the beta")
    first_id = thread["comments"].first["id"]
    log_in_as @third
    post path("/#{thread['id']}/replies"), params: { body: "Agreed" }, as: :json
    reply_id = response.parsed_body["thread"]["comments"].last["id"]

    delete path("/#{thread['id']}/comments/#{first_id}"), as: :json
    assert_response :forbidden
    delete path("/#{thread['id']}/comments/#{reply_id}"), as: :json
    assert_response :success
    assert_not response.parsed_body["thread_deleted"]

    # The channel's creator may delete anyone's
    log_in_as @writer
    delete path("/#{thread['id']}/comments/#{first_id}"), as: :json
    assert_response :success
    assert response.parsed_body["thread_deleted"]
    assert_not DocumentCommentThread.exists?(thread["id"])
  end

  test "someone outside a public channel reads its comments but can't write; an archived channel's are read-only" do
    log_in_as @reader
    thread = comment_on("the beta")

    log_in_as @outsider
    get path, as: :json
    assert_response :success
    assert_equal 1, response.parsed_body["threads"].size
    post path("/#{thread['id']}/replies"), params: { body: "Me too" }, as: :json
    assert_response :not_found

    @channel.update!(archived_at: Time.current)
    log_in_as @reader
    post path("/#{thread['id']}/replies"), params: { body: "Still?" }, as: :json
    assert_response :forbidden
    patch path("/#{thread['id']}"), params: { resolved: true }, as: :json
    assert_response :forbidden
  end

  test "the push goes to notified people with a device, not while Parletto is open" do
    subscribe_device(@writer)
    subscribe_device(@third)
    log_in_as @reader

    pushes = capture_pushes do
      comment_on("the beta")
      perform_enqueued_jobs(only: DocumentCommentPushJob)
    end

    thread = DocumentCommentThread.last
    payload = push_payload(pushes.sole)
    assert_equal "Ray Reader commented on Launch plan", payload["title"]
    assert_equal "Is May realistic?", payload["body"]
    assert_equal "/organizations/#{@organization.id}/channels/#{@channel.id}?tab=docs&doc=#{@document.id}&comment=#{thread.id}",
      payload["url"]

    Presence.stub(:active?, true) do
      log_in_as @third
      pushes = capture_pushes do
        post path("/#{thread.id}/replies"), params: { body: "Open tab" }, as: :json
        perform_enqueued_jobs(only: DocumentCommentPushJob)
      end
    end
    assert_empty pushes
  end

  # "Include a preview of the message in each notification" off (PCORE-976)
  test "someone with previews off gets the comment's notification and push without its text" do
    @writer.update!(notification_previews: false)
    subscribe_device(@writer)
    subscribe_device(@third)
    ChannelMembership.find_by!(user: @third, channel: @channel).update!(notification_level: "all")
    log_in_as @reader

    broadcasts = nil
    pushes = capture_pushes do
      broadcasts = capture_broadcasts { comment_on("the beta", body: "@Tess Third the budget is 40k") }
      perform_enqueued_jobs(only: DocumentCommentPushJob)
    end

    notifications = notified(broadcasts).to_h { |b| [ b[:user], b[:payload] ] }
    assert_nil notifications.fetch(@writer)[:preview]
    assert notifications.fetch(@writer)[:preview_hidden]
    assert_equal "@Tess Third the budget is 40k", notifications.fetch(@third)[:preview]
    assert_nil notifications.fetch(@third)[:preview_hidden]

    bodies = pushes.map { |push| push_payload(push)["body"] }.sort
    assert_equal [ "@Tess Third the budget is 40k", "New comment from Ray Reader on Launch plan" ], bodies
  end
end
