require "test_helper"

# With a bot token, "Send later" works in a channel the
# bot is in, as for any member: schedule, list its own, edit and cancel. Its
# scheduled messages stay private to it, and when one is due the job posts it
# with the bot as its author. It can also send its own now.
class BotScheduledMessagesTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("bot-scheduled-owner@example.com", "Scheduled Owner")
    @organization = create_organization("Bot Scheduled Org")
    @channel = create_channel("bot-scheduled-room")
    @other_channel = create_channel("bot-scheduled-other-room")
    @user.ensure_membership_in(@channel)
    @user.ensure_membership_in(@other_channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Reminder bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def schedule(text = "Daily status", at: 1.hour.from_now, channel: @channel, headers: auth)
    post "/api/v1/channels/#{channel.id}/scheduled_messages",
      params: { content: "<div>#{text}</div>", send_at: at.iso8601 }, headers: headers, as: :json
  end

  def list(channel = @channel)
    get "/api/v1/channels/#{channel.id}/scheduled_messages", headers: auth, as: :json
  end

  # The rate limit counters and Idempotency-Keys are kept, for the block
  def with_stores(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    store = Api::V1::BaseController.cache_store
    store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      store.stub(:read, ->(*args, **kwargs) { memory_store.read(*args, **kwargs) }) do
        store.stub(:write, ->(*args, **kwargs) { memory_store.write(*args, **kwargs) }) do
          Rails.stub(:cache, ActiveSupport::Cache::MemoryStore.new, &block)
        end
      end
    end
  end

  test "a bot schedules a message as a write, and its send is scheduled for then" do
    at = 1.hour.from_now.change(usec: 0)

    assert_enqueued_with(job: SendScheduledMessagesJob, at: at) do
      schedule("Standup in 5", at: at)
    end

    assert_response :created
    assert_equal true, response.parsed_body["success"]
    scheduled = ScheduledMessage.sole
    assert_equal [ @bot.user, @channel, at ], [ scheduled.user, scheduled.channel, scheduled.send_at ]
    assert_equal "Standup in 5", response.parsed_body.dig("scheduled_message", "excerpt")
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal 0, Message.where(channel: @channel).count, "nothing is posted yet"
  end

  test "a bot lists only its own scheduled messages, as a read" do
    ours = ScheduledMessage.create!(user: @bot.user, channel: @channel, content: "<div>Ours</div>", send_at: 2.hours.from_now)
    ScheduledMessage.create!(user: @user, channel: @channel, content: "<div>The owner's</div>", send_at: 1.hour.from_now)

    list

    assert_response :success
    assert_equal [ ours.id ], response.parsed_body["scheduled_messages"].map { |s| s["id"] }
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    log_in_as @user
    get "/api/v1/channels/#{@channel.id}/scheduled_messages", as: :json
    assert_equal [ "The owner's" ], response.parsed_body["scheduled_messages"].map { |s| s["excerpt"] },
      "the bot's stay private to it"
  end

  test "a bot lists its own in every channel it is in, with the channel" do
    @bot.user.ensure_membership_in(@other_channel)
    there = ScheduledMessage.create!(user: @bot.user, channel: @other_channel, content: "<div>There</div>", send_at: 1.hour.from_now)
    here = ScheduledMessage.create!(user: @bot.user, channel: @channel, content: "<div>Here</div>", send_at: 2.hours.from_now)
    ScheduledMessage.create!(user: @user, channel: @channel, content: "<div>The owner's</div>", send_at: 1.hour.from_now)

    get "/api/v1/scheduled_messages", headers: auth, as: :json

    assert_response :success
    rows = response.parsed_body["scheduled_messages"]
    assert_equal [ there.id, here.id ], rows.map { |s| s["id"] }
    assert_equal [ "bot-scheduled-other-room", "bot-scheduled-room" ], rows.map { |s| s.dig("channel", "name") }
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "a bot edits and cancels its own, but not someone else's" do
    ours = ScheduledMessage.create!(user: @bot.user, channel: @channel, content: "<div>Ours</div>", send_at: 2.hours.from_now)
    theirs = ScheduledMessage.create!(user: @user, channel: @channel, content: "<div>Theirs</div>", send_at: 1.hour.from_now)
    later = 3.hours.from_now.change(usec: 0)

    assert_enqueued_with(job: SendScheduledMessagesJob, at: later) do
      patch "/api/v1/scheduled_messages/#{ours.id}", params: { content: "<div>Edited</div>", send_at: later.iso8601 },
        headers: auth, as: :json
    end
    assert_response :success
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal [ "<div>Edited</div>", later ], ours.reload.then { |s| [ s.content, s.send_at ] }

    patch "/api/v1/scheduled_messages/#{theirs.id}", params: { content: "<div>Hijacked</div>" }, headers: auth, as: :json
    assert_response :not_found
    delete "/api/v1/scheduled_messages/#{theirs.id}", headers: auth, as: :json
    assert_response :not_found
    assert theirs.reload.pending?
    assert_equal "<div>Theirs</div>", theirs.content

    delete "/api/v1/scheduled_messages/#{ours.id}", headers: auth, as: :json
    assert_response :success
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_not ours.reload.pending?
    assert ours.cancelled_at
  end

  test "a channel the bot isn't in, or another organization's, is a 404" do
    schedule(channel: @other_channel)
    assert_response :not_found
    list(@other_channel)
    assert_response :not_found

    @organization = create_organization("Bot Scheduled Other Org")
    foreign = create_channel("bot-scheduled-foreign-room")
    @bot.user.ensure_membership_in(foreign)
    schedule(channel: foreign)
    assert_response :not_found
    assert_equal 0, ScheduledMessage.count

    # Its own, but in a channel it has since left
    left = ScheduledMessage.create!(user: @bot.user, channel: @channel, content: "<div>Ours</div>", send_at: 1.hour.from_now)
    @bot.user.channel_memberships.find_by!(channel: @channel).destroy!
    patch "/api/v1/scheduled_messages/#{left.id}", params: { content: "<div>Edited</div>" }, headers: auth, as: :json
    assert_response :not_found
  end

  def send_now(scheduled, headers: auth)
    post "/api/v1/scheduled_messages/#{scheduled.id}/send_now", headers: headers, as: :json
  end

  test "a bot sends its own now, as a write, posted with the bot as its author" do
    ours = ScheduledMessage.create!(user: @bot.user, channel: @channel, content: "<div>Deploy is done</div>", send_at: 1.hour.from_now)
    owner_membership = ChannelMembership.find_by!(user: @user, channel: @channel)

    send_now(ours)

    assert_response :success
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    message = @channel.messages.sole
    assert_equal({ "success" => true, "message_id" => message.id }, response.parsed_body)
    assert_equal [ @bot.user, "Deploy is done" ], [ message.user, message.plain_text.strip ]
    assert_not message.app_message?
    assert ours.reload.sent_at.present?, "marked sent, as for a person"
    assert_equal message, ours.message
    assert_equal 1, owner_membership.reload.unread_count

    get "/api/v1/channels/#{@channel.id}/scheduled_messages", headers: auth, as: :json
    assert_equal [], response.parsed_body["scheduled_messages"], "no longer pending"
  end

  test "sending it again, even with the same Idempotency-Key, doesn't post it twice" do
    ours = ScheduledMessage.create!(user: @bot.user, channel: @channel, content: "<div>Once</div>", send_at: 1.hour.from_now)

    with_stores do
      headers = auth.merge("Idempotency-Key" => "send-now-once")
      send_now(ours, headers: headers)
      assert_response :success

      send_now(ours, headers: headers)
      assert_response :not_found, "already sent, as for a person"
      send_now(ours)
      assert_response :not_found
    end

    assert_equal 1, @channel.messages.count

    # The job's own run for its old time finds it sent and does nothing
    travel 2.hours do
      SendScheduledMessagesJob.perform_now(ours)
    end
    assert_equal 1, @channel.messages.count
  end

  test "someone else's, a cancelled one, one in a channel the bot left or another organization's is a 404" do
    theirs = ScheduledMessage.create!(user: @user, channel: @channel, content: "<div>The owner's</div>", send_at: 1.hour.from_now)
    other_bot = Bot.build_for(organization: @organization, created_by: @user, name: "Other bot")
    other_bot.save!
    other_bot.user.ensure_membership_in(@channel)
    other_bots = ScheduledMessage.create!(user: other_bot.user, channel: @channel, content: "<div>Other bot's</div>", send_at: 1.hour.from_now)
    cancelled = ScheduledMessage.create!(user: @bot.user, channel: @channel, content: "<div>Cancelled</div>", send_at: 1.hour.from_now)
    cancelled.cancel!

    [ theirs, other_bots, cancelled ].each do |scheduled|
      send_now(scheduled)
      assert_response :not_found
      assert_equal false, response.parsed_body["success"]
      assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    end
    assert theirs.reload.pending?
    assert other_bots.reload.pending?

    @organization = create_organization("Bot Scheduled Send Other Org")
    foreign = create_channel("bot-scheduled-send-foreign-room")
    @bot.user.ensure_membership_in(foreign)
    foreign_one = ScheduledMessage.new(user: @bot.user, channel: foreign, content: "<div>Foreign</div>", send_at: 1.hour.from_now)
    foreign_one.save!(validate: false)
    send_now(foreign_one)
    assert_response :not_found

    left = ScheduledMessage.create!(user: @bot.user, channel: @channel, content: "<div>Left</div>", send_at: 1.hour.from_now)
    @bot.user.channel_memberships.find_by!(channel: @channel).destroy!
    send_now(left)
    assert_response :not_found

    assert_equal 0, Message.where(user: @bot.user).count
  end

  test "a deleted channel's is a 404, and an archived channel's is cancelled unsent, as for a person" do
    archived = ScheduledMessage.create!(user: @bot.user, channel: @channel, content: "<div>Archived</div>", send_at: 1.hour.from_now)
    @bot.user.ensure_membership_in(@other_channel)
    deleted = ScheduledMessage.create!(user: @bot.user, channel: @other_channel, content: "<div>Deleted</div>", send_at: 1.hour.from_now)
    @channel.update_columns(archived_at: Time.current)
    @other_channel.update_columns(deleted_at: Time.current)

    send_now(deleted)
    assert_response :not_found
    assert deleted.reload.pending?

    send_now(archived)
    assert_response :unprocessable_entity
    assert_equal [ "The message could not be sent." ], response.parsed_body["errors"]
    assert archived.reload.cancelled_at

    assert_equal 0, Message.where(user: @bot.user).count
  end

  test "a person's send now is unchanged" do
    theirs = ScheduledMessage.create!(user: @user, channel: @channel, content: "<div>The owner's</div>", send_at: 1.hour.from_now)
    log_in_as @user

    post "/api/v1/scheduled_messages/#{theirs.id}/send_now", as: :json

    assert_response :success
    assert_equal [ @user ], @channel.messages.map(&:user)
    assert_nil response.headers["X-RateLimit-Limit"]
  end

  test "a retry with the same Idempotency-Key schedules it once" do
    with_stores do
      at = 1.hour.from_now
      headers = auth.merge("Idempotency-Key" => "status-2026-11-05")
      schedule(at: at, headers: headers)
      first = response.body

      schedule(at: at, headers: headers)

      assert_response :created
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_equal first, response.body
      assert_equal 1, ScheduledMessage.count
    end
  end

  test "when it is due, the job posts it with the bot as its author" do
    schedule("Daily status: all green", at: 1.hour.from_now)
    scheduled = ScheduledMessage.sole

    travel 2.hours do
      SendScheduledMessagesJob.perform_now(scheduled)
    end

    message = scheduled.reload.message
    assert message, "it was posted, not cancelled"
    assert_nil scheduled.cancelled_at
    assert_equal [ @bot.user, @channel ], [ message.user, message.channel ]
    assert_not message.app_message?
    assert_includes message.content.to_plain_text, "Daily status: all green"
  end

  test "a revoked bot's pending scheduled messages are cancelled, not posted" do
    schedule(at: 1.hour.from_now)
    scheduled = ScheduledMessage.sole

    @bot.revoke!
    travel 2.hours do
      SendScheduledMessagesJob.perform_now(scheduled)
    end

    assert_nil scheduled.reload.message_id
    assert scheduled.cancelled_at
    assert_equal 0, Message.where(channel: @channel).count
  end
end
