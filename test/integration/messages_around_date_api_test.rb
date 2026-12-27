require "test_helper"

# GET /api/v1/channels/:id/messages?around_date=:time is "Jump to date": the
# page of history around the first message at or after the time, scoped like
# the index. The web app sends the user's local midnight (PCORE-823).
class MessagesAroundDateApiTest < ActionDispatch::IntegrationTest
  HALF = ApplicationConstants::MESSAGES_AROUND_HALF_PAGE

  def setup
    @created_objects = []
    @user = create_user("around-date-me@example.com", "Around Date Me")
    @other = create_user("around-date-other@example.com", "Around Date Other")
    @organization = create_organization("Around Date Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("around-date-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  # One message a day, the first at start, at noon UTC
  def send_daily_messages(count, start: Time.utc(2026, 11, 1, 12))
    Array.new(count) do |i|
      Message.create!(user: @other, channel: @channel, content: "<div>Day #{i}</div>", created_at: start + i.days)
    end
  end

  def around_date(value, **params)
    get "/api/v1/channels/#{@channel.id}/messages", params: { around_date: value, **params }, as: :json
  end

  def ids(body)
    body["messages"].map { |m| m["id"] }
  end

  test "centres the page on the first message at or after the time" do
    messages = send_daily_messages(40)

    around_date("2026-11-21T00:00:00Z")

    assert_response :success
    body = response.parsed_body
    target = messages[20]
    assert_equal target.id, body["target_id"]
    assert_nil body["target_thread_root_id"]
    assert_equal messages[(20 - HALF)..(20 + HALF)].map(&:id), ids(body)
    assert body["has_more"]
    assert body["has_newer"]
    assert_equal messages[20 - HALF].id, body["oldest_id"]
  end

  test "a day starts at the user's local midnight, given as an offset" do
    # 23:00 UTC on Nov 2 is already Nov 3 in UTC+2
    late = Message.create!(user: @other, channel: @channel, content: "<div>Late</div>", created_at: Time.utc(2026, 11, 2, 23))
    Message.create!(user: @other, channel: @channel, content: "<div>Earlier</div>", created_at: Time.utc(2026, 11, 2, 12))

    around_date("2026-11-03T00:00:00+02:00")

    assert_equal late.id, response.parsed_body["target_id"]
  end

  test "before the first message lands on the first" do
    messages = send_daily_messages(5)

    around_date("2020-01-01T00:00:00Z")

    body = response.parsed_body
    assert_equal messages.first.id, body["target_id"]
    assert_equal messages.map(&:id), ids(body)
    assert_not body["has_more"]
    assert_not body["has_newer"]
  end

  test "after the last message lands on the latest" do
    messages = send_daily_messages(30)

    around_date("2030-01-01T00:00:00Z")

    body = response.parsed_body
    assert_equal messages.last.id, body["target_id"]
    assert_equal messages.last(HALF + 1).map(&:id), ids(body)
    assert body["has_more"]
    assert_not body["has_newer"]
  end

  test "an empty channel gives an empty page" do
    around_date("2026-11-21T00:00:00Z")

    assert_response :success
    body = response.parsed_body
    assert_equal [], body["messages"]
    assert_nil body["target_id"]
    assert_not body["has_more"]
    assert_not body["has_newer"]
  end

  test "passes over replies kept in their thread and deleted messages" do
    root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>", created_at: Time.utc(2026, 11, 1, 12))
    Message.create!(user: @other, channel: @channel, thread_root: root, content: "<div>Reply</div>", created_at: Time.utc(2026, 11, 3, 12))
    deleted = Message.create!(user: @other, channel: @channel, content: "<div>Gone</div>", created_at: Time.utc(2026, 11, 4, 12))
    deleted.update_column(:deleted_at, Time.current)
    landed = Message.create!(user: @other, channel: @channel, content: "<div>Here</div>", created_at: Time.utc(2026, 11, 5, 12))

    around_date("2026-11-02T00:00:00Z")

    body = response.parsed_body
    assert_equal landed.id, body["target_id"]
    assert_equal [ root.id, deleted.id, landed.id ], ids(body)
  end

  test "an invalid time is a bad request" do
    send_daily_messages(2)

    around_date("yesterday")

    assert_response :bad_request
    assert_equal [ "around_date is invalid" ], response.parsed_body["errors"]
  end

  test "can't be combined with another cursor" do
    messages = send_daily_messages(2)

    around_date("2026-11-01T00:00:00Z", around: messages.first.id)

    assert_response :bad_request
    assert_equal [ "around_date can't be combined with after_id, before_id or around" ], response.parsed_body["errors"]
  end

  test "a non-member of a private channel gets not found" do
    hidden_channel = Channel.create!(name: "around-date-hidden", kind: :private_channel, organization: @organization, created_by: @other)
    ChannelMembership.create!(user: @other, channel: hidden_channel)
    Message.create!(user: @other, channel: hidden_channel, content: "<div>Hidden</div>")

    get "/api/v1/channels/#{hidden_channel.id}/messages", params: { around_date: "2020-01-01T00:00:00Z" }, as: :json

    assert_response :not_found
    assert_nil response.parsed_body["messages"]
  end
end
