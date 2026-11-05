require "test_helper"

# PCORE-327: GET /api/v1/channels/:id/messages takes ?limit= for the index and
# after_id pages. Above 100 is clamped to 100; missing, non-numeric or below 1
# is the default page size. around keeps its fixed window.
class MessagesLimitApiTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE
  MAX = ApplicationConstants::MAX_MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("limit-owner@example.com", "Limit Owner")
    @member = create_user("limit-member@example.com", "Limit Member")
    @organization = create_organization("Limit Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("limit-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Limit bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def messages_path
    "/api/v1/channels/#{@channel.id}/messages"
  end

  def send_messages(count)
    Array.new(count) { |i| Message.create!(user: @member, channel: @channel, content: "<div>Message #{i}</div>") }
  end

  def ids
    response.parsed_body["messages"].map { |m| m["id"] }
  end

  test "limit=5 with after_id pages forward 5 at a time" do
    seen = send_messages(2)
    newer = send_messages(12)

    get messages_path, params: { after_id: seen.last.id, limit: 5 }, headers: auth, as: :json

    assert_response :success
    body = response.parsed_body
    assert_equal newer.first(5).map(&:id), ids
    assert body["has_more"]
    assert_equal newer[0].id, body["oldest_id"]
    assert_equal newer[4].id, body["newest_id"]

    get messages_path, params: { after_id: body["newest_id"], limit: 5 }, headers: auth, as: :json
    body = response.parsed_body
    assert_equal newer[5, 5].map(&:id), ids
    assert body["has_more"]

    get messages_path, params: { after_id: body["newest_id"], limit: 5 }, headers: auth, as: :json
    body = response.parsed_body
    assert_equal newer.last(2).map(&:id), ids
    assert_not body["has_more"]
    assert_equal newer.last.id, body["newest_id"]
  end

  test "a page of exactly limit messages has no more" do
    seen = send_messages(1).first
    newer = send_messages(5)

    get messages_path, params: { after_id: seen.id, limit: 5 }, headers: auth, as: :json

    assert_equal newer.map(&:id), ids
    assert_not response.parsed_body["has_more"]
  end

  test "limit=500 is clamped to 100" do
    messages = send_messages(MAX + 5)

    get messages_path, params: { after_id: 0, limit: 500 }, headers: auth, as: :json
    assert_response :success
    assert_equal messages.first(MAX).map(&:id), ids
    assert response.parsed_body["has_more"]

    get messages_path, params: { limit: 500 }, headers: auth, as: :json
    assert_response :success
    assert_equal messages.last(MAX).map(&:id), ids
    assert response.parsed_body["has_more"]
  end

  test "limit=0, a negative, a non-numeric or an empty limit falls back to the default" do
    messages = send_messages(PAGE + 5)

    [ 0, -3, "abc", "5abc", "" ].each do |limit|
      get messages_path, params: { limit: limit }, headers: auth, as: :json
      assert_response :success
      assert_equal messages.last(PAGE).map(&:id), ids, "limit=#{limit.inspect}"
      assert response.parsed_body["has_more"]

      get messages_path, params: { after_id: 0, limit: limit }, headers: auth, as: :json
      assert_response :success
      assert_equal messages.first(PAGE).map(&:id), ids, "after_id limit=#{limit.inspect}"
    end
  end

  test "limit=1 is a page of one" do
    messages = send_messages(3)

    get messages_path, params: { limit: 1 }, headers: auth, as: :json

    assert_equal [ messages.last.id ], ids
    assert response.parsed_body["has_more"]
    assert_equal messages.last.id, response.parsed_body["oldest_id"]
  end

  test "before_id with limit pages backwards limit at a time" do
    messages = send_messages(12)

    get messages_path, params: { limit: 5 }, headers: auth, as: :json
    body = response.parsed_body
    assert_equal messages.last(5).map(&:id), ids
    assert body["has_more"]
    assert_equal messages[7].id, body["oldest_id"]
    assert_equal %w[has_more messages oldest_id success], body.keys.sort

    get messages_path, params: { before_id: body["oldest_id"], limit: 5 }, headers: auth, as: :json
    body = response.parsed_body
    assert_equal messages[2, 5].map(&:id), ids
    assert body["has_more"]

    get messages_path, params: { before_id: body["oldest_id"], limit: 5 }, headers: auth, as: :json
    body = response.parsed_body
    assert_equal messages.first(2).map(&:id), ids
    assert_not body["has_more"]
    assert_equal messages.first.id, body["oldest_id"]
  end

  test "around keeps its fixed window whatever the limit" do
    messages = send_messages(30)
    target = messages[15]
    half = ApplicationConstants::MESSAGES_AROUND_HALF_PAGE

    get messages_path, params: { around: target.id, limit: 3 }, headers: auth, as: :json

    assert_response :success
    assert_equal messages[(15 - half)..(15 + half)].map(&:id), ids
  end

  test "works for a member with a session, and without limit people still get the default" do
    messages = send_messages(PAGE + 5)
    log_in_as @user

    get messages_path, as: :json
    assert_equal messages.last(PAGE).map(&:id), ids

    get messages_path, params: { limit: 7 }, as: :json
    assert_equal messages.last(7).map(&:id), ids
  end

  # The rich text preload from PCORE-320 has to hold for the biggest page
  test "a page of 100 does not run a query per message" do
    seen = send_messages(1).first
    send_messages(1)
    get messages_path, params: { after_id: seen.id, limit: MAX }, headers: auth, as: :json
    few_after = count_queries { get messages_path, params: { after_id: seen.id, limit: MAX }, headers: auth, as: :json }
    few_index = count_queries { get messages_path, params: { limit: MAX }, headers: auth, as: :json }

    newer = send_messages(MAX)
    newer.first(3).each { |m| m.reactions.create!(user: @user, emoji: "👍") }
    many_after = count_queries { get messages_path, params: { after_id: seen.id, limit: MAX }, headers: auth, as: :json }
    assert_equal MAX, ids.length
    many_index = count_queries { get messages_path, params: { limit: MAX }, headers: auth, as: :json }
    assert_equal MAX, ids.length

    assert_operator many_after, :<=, few_after + 2
    assert_operator many_index, :<=, few_index + 2
  end

  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end
end
