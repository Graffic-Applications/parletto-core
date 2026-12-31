require "test_helper"

# Each top-level message a bot reads says whether its thread has
# replies (reply_count) and which is the newest (last_reply_id), so an agent
# reads the thread only when something changed. Deleted replies don't count.
class BotThreadSummaryTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-summary-owner@example.com", "Summary Owner")
    @member = create_user("bot-summary-member@example.com", "Summary Member")
    @organization = create_organization("Bot Summary Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("summary-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Summary bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
    @start = post_message

    @quiet = post_message(content: "<div>No replies</div>")
    @busy = post_message(content: "<div>Two replies</div>")
    @first_reply = reply(@busy)
    @last_reply = reply(@busy)
    @emptied = post_message(content: "<div>Replies all deleted</div>")
    2.times { reply(@emptied, deleted_at: Time.current) }
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def messages_path
    "/api/v1/channels/#{@channel.id}/messages"
  end

  def post_message(user: @member, content: "<div>Hello</div>", **attrs)
    Message.create!(user: user, channel: @channel, content: content, **attrs)
  end

  def reply(root, **attrs)
    post_message(thread_root: root, **attrs)
  end

  def by_id(messages)
    messages.index_by { |m| m["id"] }
  end

  def assert_summaries(messages)
    assert_equal 0, messages[@quiet.id]["reply_count"]
    assert_nil messages[@quiet.id]["last_reply_id"]
    assert_equal 2, messages[@busy.id]["reply_count"]
    assert_equal @last_reply.id, messages[@busy.id]["last_reply_id"]
    assert_equal 0, messages[@emptied.id]["reply_count"]
    assert_nil messages[@emptied.id]["last_reply_id"]
  end

  test "the channel index has reply_count and last_reply_id on each message" do
    get messages_path, headers: auth, as: :json

    assert_response :success
    assert_summaries(by_id(response.parsed_body["messages"]))
    # The reply row's faces are for people (docs/bots-api.md)
    assert response.parsed_body["messages"].none? { |m| m.key?("repliers") }
  end

  test "after_id, before_id and around pages have them too" do
    get messages_path, params: { after_id: @start.id }, headers: auth, as: :json
    assert_summaries(by_id(response.parsed_body["messages"]))

    newer = post_message
    get messages_path, params: { before_id: newer.id }, headers: auth, as: :json
    assert_summaries(by_id(response.parsed_body["messages"]))

    get messages_path, params: { around: @busy.id }, headers: auth, as: :json
    assert_summaries(by_id(response.parsed_body["messages"]))
  end

  test "reading one message has them" do
    messages = [ @quiet, @busy, @emptied ].to_h do |message|
      get "#{messages_path}/#{message.id}", headers: auth, as: :json
      assert_response :success
      [ message.id, response.parsed_body["message"] ]
    end

    assert_summaries(messages)
  end

  test "the thread's root has them, and a reply has none of its own" do
    get "#{messages_path}/#{@busy.id}/thread", headers: auth, as: :json

    assert_response :success
    body = response.parsed_body
    assert_equal 2, body["root_message"]["reply_count"]
    assert_equal @last_reply.id, body["root_message"]["last_reply_id"]
    assert_equal [ 0 ], body["replies"].map { |m| m["reply_count"] }.uniq
    assert_equal [ nil ], body["replies"].map { |m| m["last_reply_id"] }.uniq
  end

  test "a new reply changes last_reply_id, deleting it changes it back" do
    newest = reply(@busy)
    get "#{messages_path}/#{@busy.id}", headers: auth, as: :json
    assert_equal 3, response.parsed_body["message"]["reply_count"]
    assert_equal newest.id, response.parsed_body["message"]["last_reply_id"]

    newest.update!(deleted_at: Time.current)
    get "#{messages_path}/#{@busy.id}", headers: auth, as: :json
    assert_equal 2, response.parsed_body["message"]["reply_count"]
    assert_equal @last_reply.id, response.parsed_body["message"]["last_reply_id"]
  end

  test "the event feed has them on top-level messages" do
    get "/api/v1/bot/events", params: { after_id: @start.id }, headers: auth, as: :json

    assert_response :success
    events = by_id(response.parsed_body["events"])
    # The feed leaves deleted messages out, and has the live replies
    assert_summaries(events)
    assert_equal 0, events[@first_reply.id]["reply_count"]
    assert_nil events[@first_reply.id]["last_reply_id"]
  end

  test "people's messages keep reply_count as it was and have no last_reply_id" do
    log_in_as(@member)

    get messages_path, as: :json

    assert_response :success
    messages = by_id(response.parsed_body["messages"])
    assert_equal 2, messages[@busy.id]["reply_count"]
    assert_equal 2, messages[@emptied.id]["reply_count"]
    assert_not messages[@busy.id].key?("last_reply_id")
  end

  test "the index takes no query per message for reply counts" do
    @channel = create_channel("summary-count")
    [ @member, @bot.user ].each { |user| user.ensure_membership_in(@channel) }
    root = post_message
    reply(root)
    get messages_path, headers: auth, as: :json
    few = count_queries { get messages_path, headers: auth, as: :json }

    Array.new(9) { post_message }.each_with_index { |message, i| reply(message, deleted_at: i.even? ? Time.current : nil) }
    many = count_queries { get messages_path, headers: auth, as: :json }

    assert_equal 10, response.parsed_body["messages"].length
    assert_equal few, many
  end

  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end
end
