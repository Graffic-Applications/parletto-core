require "test_helper"

# PCORE-339: GET /api/v1/bot/events takes limit as channel reads do
# (PCORE-327). Above 100 is clamped to 100; missing, non-numeric or below 1
# is the default page size. has_more and newest_id follow the page.
class BotEventsLimitTest < ActionDispatch::IntegrationTest
  PAGE = ApplicationConstants::MESSAGE_PAGE_SIZE
  MAX = ApplicationConstants::MAX_MESSAGE_PAGE_SIZE

  def setup
    @created_objects = []
    @user = create_user("bot-events-limit-owner@example.com", "Limit Owner")
    @organization = create_organization("Bot Events Limit Org")
    @channel = create_channel("events-limit-room")
    @other_channel = create_channel("events-limit-other-room")
    [ @channel, @other_channel ].each { |channel| ChannelMembership.create!(user: @user, channel: channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Limit bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
    @bot.user.ensure_membership_in(@other_channel)

    @start = Message.create!(user: @user, channel: @channel, content: "<div>Before the cursor</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  # Alternating channels, so a page spans both
  def post_messages(count)
    Array.new(count) do |i|
      Message.create!(user: @user, channel: i.even? ? @channel : @other_channel, content: "<div>Event #{i}</div>")
    end
  end

  def get_events(**params)
    get "/api/v1/bot/events", params: { after_id: @start.id, **params }, headers: auth, as: :json
  end

  def ids
    response.parsed_body["events"].map { |e| e["id"] }
  end

  test "limit 5 over 7 events returns the oldest 5 and has_more" do
    messages = post_messages(7)

    get_events(limit: 5)

    assert_response :success
    assert_equal messages.first(5).map(&:id), ids
    assert response.parsed_body["has_more"]
    assert_equal messages[4].id, response.parsed_body["newest_id"]

    get_events(after_id: response.parsed_body["newest_id"], limit: 5)
    assert_equal messages.last(2).map(&:id), ids
    assert_not response.parsed_body["has_more"]
    assert_equal messages.last.id, response.parsed_body["newest_id"]
  end

  test "a limit above 100 is clamped to 100" do
    messages = post_messages(MAX + 1)

    get_events(limit: 500)

    assert_response :success
    assert_equal messages.first(MAX).map(&:id), ids
    assert response.parsed_body["has_more"]
  end

  test "a missing, zero, negative or non-numeric limit is the default page" do
    messages = post_messages(PAGE + 1)

    [ {}, { limit: 0 }, { limit: -3 }, { limit: "abc" }, { limit: "" } ].each do |params|
      get_events(**params)

      assert_response :success
      assert_equal messages.first(PAGE).map(&:id), ids, "limit #{params[:limit].inspect}"
      assert response.parsed_body["has_more"]
    end
  end

  test "limit sizes the edits page too" do
    edited = post_messages(3)
    after_id = edited.last.id
    cursor_time = 1.minute.ago
    edited.each { |m| m.update!(content: "<div>Fixed</div>", edited_at: Time.current) }

    get_events(after_id: after_id, limit: 2, edits_after: "#{cursor_time.utc.iso8601(6)}_0")

    assert_response :success
    events = response.parsed_body["events"]
    assert_equal edited.first(2).map(&:id), events.map { |e| e["id"] }
    assert events.all? { |e| e["event"] == "edited" }
    assert response.parsed_body["has_more"]
  end

  # Thread summaries and the rich text preload have to hold for the biggest page
  test "a page of 100 does not run a query per event" do
    roots = post_messages(2)
    Message.create!(user: @user, channel: @channel, thread_root: roots.first, content: "<div>Reply</div>")
    get_events(limit: MAX)
    few = count_queries { get_events(limit: MAX) }

    newer = post_messages(MAX)
    newer.first(3).each { |m| m.reactions.create!(user: @user, emoji: "👍") }
    newer.first(3).each { |m| Message.create!(user: @user, channel: m.channel, thread_root: m, content: "<div>Reply</div>") }
    many = count_queries { get_events(limit: MAX) }
    assert_equal MAX, ids.length

    assert_operator many, :<=, few + 2
  end

  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end
end
