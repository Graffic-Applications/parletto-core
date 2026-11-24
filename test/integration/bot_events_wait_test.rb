require "test_helper"

# GET /api/v1/bot/events?wait= long-polls: with nothing new the request holds
# until an event arrives or wait seconds pass. Empty polls leave no info line.
class BotEventsWaitTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-wait-owner@example.com", "Wait Owner")
    @member = create_user("bot-wait-member@example.com", "Wait Member")
    @organization = create_organization("Bot Wait Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("wait-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @member, channel: @channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Wait bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)

    @start = Message.create!(user: @member, channel: @channel, content: "<div>Before the cursor</div>")
  end

  def get_events(**params)
    get "/api/v1/bot/events", params: { after_id: @start.id, **params },
      headers: { "Authorization" => "Bearer #{@bot.token}" }, as: :json
  end

  def ids
    response.parsed_body["events"].map { |e| e["id"] }
  end

  def timed
    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    yield
    Process.clock_gettime(Process::CLOCK_MONOTONIC) - started
  end

  # A fake clock that sleeping moves forward, so no test waits for real
  def with_fake_clock
    clock = 0.0
    pauses = []
    Api::V1::BotEventsController.stub(:monotonic_now, -> { clock }) do
      Api::V1::BotEventsController.stub(:pause, ->(seconds) { pauses << seconds; clock += seconds }) do
        yield pauses
      end
    end
  end

  def capture_log(level)
    io = StringIO.new
    original = Rails.logger
    original_controller = ActionController::Base.logger
    # One object for both, as in production
    Rails.logger = ActionController::Base.logger = ActiveSupport::Logger.new(io).tap { |logger| logger.level = level }
    yield
    io.string
  ensure
    Rails.logger = original
    ActionController::Base.logger = original_controller
  end

  test "without wait an empty poll answers at once" do
    elapsed = timed { get_events(wait: 0) }

    assert_response :success
    assert_equal [], ids
    assert_operator elapsed, :<, 0.5
  end

  test "wait=2 with nothing new answers [] after about 2 seconds" do
    elapsed = timed { get_events(wait: 2) }

    assert_response :success
    assert_equal [], ids
    assert_nil response.parsed_body["newest_id"]
    assert_operator elapsed, :>=, 1.8
    assert_operator elapsed, :<, 3
  end

  test "a message posted while the poll waits comes back at once" do
    poster = Thread.new do
      sleep 1
      Message.create!(user: @member, channel: @channel, content: "<div>Arrived</div>")
    end

    elapsed = timed { get_events(wait: 10) }
    arrived = poster.value

    assert_response :success
    assert_equal [ arrived.id ], ids
    assert_operator elapsed, :<, 1.75
  ensure
    poster&.join
  end

  test "a waiting event answers without sleeping" do
    newer = Message.create!(user: @member, channel: @channel, content: "<div>Waiting</div>")

    with_fake_clock do |pauses|
      get_events(wait: 25)

      assert_equal [], pauses
    end
    assert_equal [ newer.id ], ids
  end

  test "wait is capped at 25 seconds and backs off to half a second" do
    with_fake_clock do |pauses|
      get_events(wait: 99)

      assert_in_delta 25, pauses.sum, 0.001
      assert_equal [ 0.25, 0.5, 0.5 ], pauses.first(3)
      assert_operator pauses.max, :<=, 0.5
    end
    assert_response :success
    assert_equal [], ids
  end

  # In production the new message comes from another connection, which
  # leaves this request's query cache stale
  test "each re-check goes to the database, not the query cache" do
    cached = []
    subscriber = ActiveSupport::Notifications.subscribe("sql.active_record") do |*, payload|
      cached << payload[:sql] if payload[:cached] && payload[:sql].include?("LIMIT")
    end
    with_fake_clock { get_events(wait: 3) }

    assert_response :success
    assert_equal [], cached
  ensure
    ActiveSupport::Notifications.unsubscribe(subscriber)
  end

  test "a bad wait is no wait, not an error" do
    [ "abc", "-5", "1.5", "" ].each do |value|
      with_fake_clock do |pauses|
        get_events(wait: value)

        assert_equal [], pauses, value
      end
      assert_response :success
    end
  end

  test "an edit, deletion or reaction on its cursor ends the wait" do
    get_events(edits_after: "2026-01-01T00:00:00.000000Z_0")
    cursor = response.parsed_body["edits_cursor"]
    @start.update!(content: "<div>Corrected</div>", edited_at: Time.current)

    with_fake_clock do |pauses|
      get_events(wait: 25, edits_after: cursor)

      assert_equal [], pauses
    end
    assert_equal [ "edited" ], response.parsed_body["events"].map { |e| e["event"] }
  end

  test "an empty poll writes nothing at info level" do
    log = capture_log(Logger::INFO) { get_events(wait: 0) }

    assert_response :success
    assert_equal "", log
  end

  test "a timed-out poll writes nothing at info level" do
    log = with_fake_clock { capture_log(Logger::INFO) { get_events(wait: 3) } }

    assert_response :success
    assert_equal [], ids
    assert_equal "", log
  end

  test "a poll that returned events writes one info line" do
    Message.create!(user: @member, channel: @channel, content: "<div>New</div>")

    log = capture_log(Logger::INFO) { get_events }

    assert_equal 1, ids.size
    assert_equal "Bot events: 1 event for bot ##{@bot.id}\n", log
  end

  test "warnings still get through on a quiet poll" do
    log = capture_log(Logger::INFO) do
      Api::V1::BotEventsController.stub(:pause, ->(_) { Rails.logger.warn "still here" }) do
        Api::V1::BotEventsController.stub(:monotonic_now, -> { @clock = (@clock || 0) + 1 }) { get_events(wait: 2) }
      end
    end

    assert_includes log, "still here"
    refute_includes log, "Started"
  end

  test "at debug level an empty poll logs as any request" do
    log = capture_log(Logger::DEBUG) { get_events }

    assert_includes log, "Started GET \"/api/v1/bot/events"
    assert_includes log, "Completed 200 OK"
  end

  test "other requests still log at info" do
    log = capture_log(Logger::INFO) do
      get "/api/v1/channels", headers: { "Authorization" => "Bearer #{@bot.token}" }, as: :json
    end

    assert_includes log, "Started GET \"/api/v1/channels\""
  end
end
