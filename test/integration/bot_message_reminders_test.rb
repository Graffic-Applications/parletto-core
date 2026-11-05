require "test_helper"

# PCORE-372: with a bot token, the "Remind me" endpoints people use work for
# messages in channels and DMs the bot is in, as for a member, so an agent
# follows up on an instruction later. Reminders are private to the bot. Once
# one fires it comes back as a "reminder" event in GET /api/v1/bot/events
# with reminders_after.
class BotMessageRemindersTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("bot-reminders-owner@example.com", "Reminders Owner")
    @organization = create_organization("Bot Reminders Org")
    @channel = create_channel("bot-reminders-room")
    @user.ensure_membership_in(@channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Follow-up bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @message = Message.create!(user: @user, channel: @channel, content: "<div>Check the deploy in an hour</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def remind(message, at: 1.hour.from_now, headers: auth)
    post "/api/v1/messages/#{message.id}/reminders", params: { remind_at: at.iso8601 }, headers: headers, as: :json
  end

  def listed_ids
    get "/api/v1/message_reminders", headers: auth, as: :json
    assert_response :success
    response.parsed_body["reminders"].map { |reminder| reminder["id"] }
  end

  def get_events(params)
    get "/api/v1/bot/events", params: { after_id: @message.id }.merge(params), headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  def reminder_events(body)
    body["events"].select { |event| event["event"] == "reminder" }
  end

  def fire_due
    DeliverMessageRemindersJob.perform_now
  end

  test "a bot sets a reminder, lists it and cancels it, as a member does" do
    at = 1.hour.from_now.change(usec: 0)
    assert_enqueued_with(job: DeliverMessageRemindersJob, at: at) do
      remind(@message, at: at)
    end

    assert_response :created
    assert_equal "30", response.headers["X-RateLimit-Limit"]
    reminder = MessageReminder.sole
    assert_equal [ @bot.user, @message, at ], [ reminder.user, reminder.message, reminder.remind_at ]
    body = response.parsed_body["reminder"]
    assert_equal [ reminder.id, @message.id, @channel.id, at.iso8601 ], body.values_at("id", "message_id", "channel_id", "remind_at")
    assert_equal "Check the deploy in an hour", body.dig("message", "excerpt")
    assert_equal({ "id" => @channel.id, "name" => "bot-reminders-room", "kind" => "public_channel" }, body["channel"])

    get "/api/v1/message_reminders", headers: auth, as: :json
    assert_response :success
    assert_equal [ body ], response.parsed_body["reminders"]
    assert_equal "300", response.headers["X-RateLimit-Limit"]

    delete "/api/v1/message_reminders/#{reminder.id}", headers: auth, as: :json
    assert_response :success
    assert_equal({ "success" => true }, response.parsed_body)
    assert_equal "30", response.headers["X-RateLimit-Limit"]
    assert_empty listed_ids
  end

  test "a retry with an Idempotency-Key sets one reminder" do
    memory_store = ActiveSupport::Cache::MemoryStore.new
    at = 1.hour.from_now
    Rails.stub(:cache, memory_store) do
      remind(@message, at: at, headers: auth.merge("Idempotency-Key" => "remind-1"))
      assert_response :created
      remind(@message, at: at, headers: auth.merge("Idempotency-Key" => "remind-1"))
      assert_response :created
      assert_equal "true", response.headers["Idempotent-Replayed"]
    end
    assert_equal 1, MessageReminder.where(user: @bot.user).count
  end

  test "reminders are private to the bot" do
    theirs = MessageReminder.create!(user: @user, message: @message, remind_at: 1.hour.from_now)
    remind(@message)
    mine = MessageReminder.find(response.parsed_body.dig("reminder", "id"))

    assert_equal [ mine.id ], listed_ids
    delete "/api/v1/message_reminders/#{theirs.id}", headers: auth, as: :json
    assert_response :not_found
    assert MessageReminder.exists?(theirs.id)

    log_in_as @user
    get "/api/v1/message_reminders", as: :json
    assert_equal [ theirs.id ], response.parsed_body["reminders"].map { |reminder| reminder["id"] }
  end

  test "a message in a channel the bot isn't in, or in another organization, is a 404" do
    outside = create_channel("bot-reminders-outside")
    @user.ensure_membership_in(outside)
    secret = Message.create!(user: @user, channel: outside, content: "<div>Not for bots</div>")

    other_owner = create_user("bot-reminders-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Reminders Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "elsewhere-room", organization: other_org, created_by: other_owner)
    other_owner.ensure_membership_in(foreign)
    # Even with a membership there, the bot's token is for its own organization
    @bot.user.ensure_membership_in(foreign)
    theirs = Message.create!(user: other_owner, channel: foreign, content: "<div>Theirs</div>")

    [ secret, theirs ].each do |message|
      remind(message)
      assert_response :not_found
      assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
    end
    assert_not MessageReminder.exists?(user: @bot.user)

    MessageReminder.create!(user: @bot.user, message: theirs, remind_at: 1.hour.from_now)
    assert_empty listed_ids
  end

  test "a fired reminder comes back once as a reminder event" do
    first = get_events({})
    assert_empty reminder_events(first)
    cursor = first["reminders_cursor"]
    assert_match(/\A\d{4}-\d\d-\d\dT[\d:.]+Z_0\z/, cursor)

    reply = Message.create!(user: @user, channel: @channel, thread_root: @message, content: "<div>In the thread</div>")
    remind(reply, at: 20.minutes.from_now)
    reminder = MessageReminder.sole
    assert_empty reminder_events(get_events(reminders_after: cursor))

    travel 21.minutes
    fire_due
    # Time stands still under travel; a real poll is always later than the fire
    travel 1.second
    body = get_events(reminders_after: cursor)
    events = reminder_events(body)
    assert_equal 1, events.length
    assert_equal({
      "event" => "reminder",
      "id" => reminder.id,
      "message_id" => reply.id,
      "channel_id" => @channel.id,
      "thread_root_id" => @message.id,
      "remind_at" => reminder.remind_at.iso8601,
      "fired_at" => reminder.reload.delivered_at.iso8601(6)
    }, events.sole)
    assert_equal false, body["has_more"]

    # Fired reminders leave the pending list, and come back only once
    assert_empty listed_ids
    assert_empty reminder_events(get_events(reminders_after: body["reminders_cursor"]))
  end

  test "a reminder in a DM with the bot fires too" do
    dm = Channel.find_or_create_dm([ @user.id, @bot.user_id ], @organization)
    in_dm = Message.create!(user: @user, channel: dm, content: "<div>Ping me later</div>")
    cursor = get_events({})["reminders_cursor"]
    remind(in_dm, at: 20.minutes.from_now)
    assert_response :created

    travel 21.minutes do
      fire_due
      assert_equal [ in_dm.id ], reminder_events(get_events(reminders_after: cursor)).map { |event| event["message_id"] }
    end
  end

  test "a reminder in a channel the bot left is dropped unsent" do
    cursor = get_events({})["reminders_cursor"]
    remind(@message, at: 20.minutes.from_now)
    delete "/api/v1/channels/#{@channel.id}/leave", headers: auth, as: :json
    assert_response :success

    travel 21.minutes do
      fire_due
      assert_not MessageReminder.exists?(user: @bot.user)
      assert_empty reminder_events(get_events(reminders_after: cursor))
    end
  end

  test "a page of fired reminders says there are more" do
    cursor = get_events({})["reminders_cursor"]
    3.times { |i| MessageReminder.create!(user: @bot.user, message: @message, remind_at: (20 + i).minutes.from_now) }

    travel 30.minutes do
      fire_due
      first = get_events(reminders_after: cursor, limit: 2)
      assert_equal 2, reminder_events(first).length
      assert first["has_more"]
      rest = get_events(reminders_after: first["reminders_cursor"], limit: 2)
      assert_equal 1, reminder_events(rest).length
      assert_equal MessageReminder.order(:id).pluck(:id),
        (reminder_events(first) + reminder_events(rest)).map { |event| event["id"] }.sort
    end
  end

  test "an invalid reminders_after is a 400" do
    get "/api/v1/bot/events", params: { after_id: @message.id, reminders_after: "soon" }, headers: auth, as: :json

    assert_response :bad_request
    assert_equal({ "success" => false, "errors" => [ "reminders_after is invalid" ] }, response.parsed_body)
  end
end
