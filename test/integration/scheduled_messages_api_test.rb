require "test_helper"

# "Send later". POST /api/v1/channels/:id/scheduled_messages
# schedules one, GET lists the author's pending ones in that channel, and
# PATCH, DELETE and POST send_now on /api/v1/scheduled_messages/:id edit,
# cancel and post one. Private to the author.
class ScheduledMessagesApiTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("scheduled-api-me@example.com", "Scheduled Me")
    @other = create_user("scheduled-api-other@example.com", "Scheduled Other")
    @organization = create_organization("Scheduled Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("scheduled-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def schedule(text = "Later", at: 1.hour.from_now, channel: @channel)
    post "/api/v1/channels/#{channel.id}/scheduled_messages",
      params: { content: "<div>#{text}</div>", send_at: at&.iso8601 }, as: :json
  end

  def list(channel = @channel)
    get "/api/v1/channels/#{channel.id}/scheduled_messages", as: :json
  end

  test "a member schedules a message, and its send is scheduled for then" do
    at = 1.hour.from_now.change(usec: 0)

    assert_enqueued_with(job: SendScheduledMessagesJob, at: at) do
      schedule("Standup notes", at: at)
    end

    assert_response :created
    scheduled = ScheduledMessage.sole
    assert_equal [ @user, @channel, at ], [ scheduled.user, scheduled.channel, scheduled.send_at ]
    body = response.parsed_body["scheduled_message"]
    assert_equal "Standup notes", body["excerpt"]
    assert_equal "<div>Standup notes</div>", body["content"]
    assert_equal at.iso8601, body["send_at"]
    assert_equal 0, Message.where(channel: @channel).count, "nothing is posted yet"
  end

  test "a time in the past, too far ahead or missing, or blank text, is refused" do
    [ 1.hour.ago, 2.years.from_now, nil ].each do |at|
      schedule(at: at)
      assert_response :unprocessable_entity
    end
    schedule("", at: 1.hour.from_now)
    assert_response :unprocessable_entity
    assert_equal 0, ScheduledMessage.count
  end

  test "only in the user's own channels, and not in an archived one" do
    private_channel = Channel.create!(name: "scheduled-secret", organization: @organization, created_by: @other, kind: :private_channel)
    @created_objects << private_channel
    ChannelMembership.create!(user: @other, channel: private_channel)

    schedule(channel: private_channel)
    assert_response :not_found

    @channel.update_column(:archived_at, Time.current)
    schedule
    assert_response :unprocessable_entity
    assert_equal 0, ScheduledMessage.count
  end

  test "lists the user's own pending ones in the channel, soonest first" do
    schedule("Second", at: 3.hours.from_now)
    schedule("First", at: 1.hour.from_now)
    ScheduledMessage.create!(user: @other, channel: @channel, content: "<div>Theirs</div>", send_at: 1.hour.from_now)
    ScheduledMessage.create!(user: @user, channel: @channel, content: "<div>Cancelled</div>", send_at: 1.hour.from_now).cancel!

    list

    assert_response :success
    assert_equal %w[First Second], response.parsed_body["scheduled_messages"].map { |s| s["excerpt"] }
  end

  test "editing the time reschedules it" do
    schedule("Move me")
    scheduled = ScheduledMessage.sole
    at = 5.hours.from_now.change(usec: 0)

    assert_enqueued_with(job: SendScheduledMessagesJob, at: at) do
      patch "/api/v1/scheduled_messages/#{scheduled.id}", params: { content: "<div>Moved</div>", send_at: at.iso8601 }, as: :json
    end

    assert_response :success
    assert_equal [ at, "<div>Moved</div>" ], [ scheduled.reload.send_at, scheduled.content ]
    assert_equal "Moved", response.parsed_body.dig("scheduled_message", "excerpt")
  end

  test "editing only the text doesn't schedule another run" do
    schedule("Typo")
    scheduled = ScheduledMessage.sole

    assert_no_enqueued_jobs only: SendScheduledMessagesJob do
      patch "/api/v1/scheduled_messages/#{scheduled.id}", params: { content: "<div>Fixed</div>" }, as: :json
    end
    assert_response :success
    assert_equal "<div>Fixed</div>", scheduled.reload.content
  end

  test "an edit to a time in the past is refused" do
    schedule
    scheduled = ScheduledMessage.sole

    patch "/api/v1/scheduled_messages/#{scheduled.id}", params: { send_at: 1.hour.ago.iso8601 }, as: :json

    assert_response :unprocessable_entity
  end

  test "cancels one" do
    schedule("Never mind")
    scheduled = ScheduledMessage.sole

    delete "/api/v1/scheduled_messages/#{scheduled.id}", as: :json

    assert_response :success
    assert scheduled.reload.cancelled_at.present?
    list
    assert_empty response.parsed_body["scheduled_messages"]
  end

  test "send now posts it as a normal message" do
    schedule("Right away", at: 3.hours.from_now)
    scheduled = ScheduledMessage.sole

    post "/api/v1/scheduled_messages/#{scheduled.id}/send_now", as: :json

    assert_response :success
    message = @channel.messages.sole
    assert_equal response.parsed_body["message_id"], message.id
    assert_equal [ @user, "Right away" ], [ message.user, message.plain_text.strip ]
    assert scheduled.reload.sent_at.present?
    assert_equal 1, ChannelMembership.find_by!(user: @other, channel: @channel).unread_count

    post "/api/v1/scheduled_messages/#{scheduled.id}/send_now", as: :json
    assert_response :not_found
    assert_equal 1, @channel.messages.count
  end

  test "another user's can't be seen, edited, sent or cancelled" do
    theirs = ScheduledMessage.create!(user: @other, channel: @channel, content: "<div>Theirs</div>", send_at: 1.hour.from_now)

    patch "/api/v1/scheduled_messages/#{theirs.id}", params: { content: "<div>Mine</div>" }, as: :json
    assert_response :not_found
    post "/api/v1/scheduled_messages/#{theirs.id}/send_now", as: :json
    assert_response :not_found
    delete "/api/v1/scheduled_messages/#{theirs.id}", as: :json
    assert_response :not_found
    assert theirs.reload.pending?
    assert_equal "<div>Theirs</div>", theirs.content
  end

  test "leaving the channel cancels the user's pending ones there" do
    schedule("Bye")
    scheduled = ScheduledMessage.sole

    delete "/api/v1/channels/#{@channel.id}/leave", as: :json

    assert scheduled.reload.cancelled_at.present?
  end

  test "needs a login" do
    delete session_path
    list
    assert_response :unauthorized
  end

  # PCORE-804
  def schedule_reply(root, text = "In the thread", **options)
    post "/api/v1/channels/#{@channel.id}/scheduled_messages",
      params: { content: "<div>#{text}</div>", send_at: 1.hour.from_now.iso8601, thread_root_id: root.id, **options },
      as: :json
  end

  test "a thread reply is scheduled in its thread and listed only there" do
    root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>")
    schedule("In the channel")
    schedule_reply(root, also_in_channel: true)

    assert_response :created
    body = response.parsed_body["scheduled_message"]
    assert_equal [ root.id, true ], [ body["thread_root_id"], body["also_in_channel"] ]

    list
    assert_equal [ "In the channel" ], response.parsed_body["scheduled_messages"].map { |s| s["excerpt"] }
    get "/api/v1/channels/#{@channel.id}/scheduled_messages", params: { thread_root_id: root.id }, as: :json
    assert_equal [ "In the thread" ], response.parsed_body["scheduled_messages"].map { |s| s["excerpt"] }
  end

  test "a reply's id stands for its thread's root" do
    root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>")
    reply = Message.create!(user: @other, channel: @channel, thread_root: root, content: "<div>Reply</div>")

    schedule_reply(reply)

    assert_response :created
    assert_equal root, ScheduledMessage.sole.thread_root
  end

  test "a deleted, system or other channel's root takes no scheduled reply" do
    other_channel = create_channel("scheduled-api-elsewhere")
    ChannelMembership.create!(user: @user, channel: other_channel)
    elsewhere = Message.create!(user: @other, channel: other_channel, content: "<div>Elsewhere</div>")
    deleted = Message.create!(user: @other, channel: @channel, content: "<div>Gone</div>", deleted_at: Time.current)
    joined = Message.create!(user: @other, channel: @channel, content: "<div>joined</div>", kind: "system_join")

    schedule_reply(elsewhere)
    assert_response :not_found
    schedule_reply(deleted)
    assert_response :not_found
    schedule_reply(joined)
    assert_response :unprocessable_entity
    assert_equal 0, ScheduledMessage.count
  end

  test "send now posts a thread reply in its thread" do
    root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>")
    schedule_reply(root, "Now then")
    scheduled = ScheduledMessage.sole

    post "/api/v1/scheduled_messages/#{scheduled.id}/send_now", as: :json

    assert_response :success
    reply = Message.find(response.parsed_body["message_id"])
    assert_equal [ root, "Now then" ], [ reply.thread_root, reply.plain_text.strip ]
  end

  # PCORE-810: GET /api/v1/scheduled_messages, the Drafts page's Scheduled tab
  def list_all
    get "/api/v1/scheduled_messages", as: :json
  end

  test "lists the user's pending ones in every channel of the organization, soonest first, with the channel" do
    second = create_channel("scheduled-api-second")
    ChannelMembership.create!(user: @user, channel: second)
    dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm)
    @created_objects << dm
    ChannelMembership.create!(user: @user, channel: dm)
    ChannelMembership.create!(user: @other, channel: dm)
    root = Message.create!(user: @other, channel: @channel, content: "<div>Root</div>")
    schedule("Later here", at: 3.hours.from_now)
    schedule("Soon there", at: 1.hour.from_now, channel: second)
    schedule("To Other", at: 2.hours.from_now, channel: dm)
    schedule_reply(root, "Reply")
    ScheduledMessage.where(thread_root: root).update_all(send_at: 4.hours.from_now)

    list_all

    assert_response :success
    rows = response.parsed_body["scheduled_messages"]
    assert_equal [ "Soon there", "To Other", "Later here", "Reply" ], rows.map { |s| s["excerpt"] }
    assert_equal [ second.id, "scheduled-api-second", "public_channel" ], rows[0]["channel"].values_at("id", "name", "kind")
    assert_equal [ "Scheduled Other", "direct_message" ], rows[1]["channel"].values_at("name", "kind")
    assert_equal [ root.id, @channel.id ], rows[3].values_at("thread_root_id", "channel_id")
  end

  test "the organization's list leaves out other users', other organizations', sent, cancelled and left channels' ones" do
    mine = ScheduledMessage.create!(user: @user, channel: @channel, content: "<div>Mine</div>", send_at: 1.hour.from_now)
    ScheduledMessage.create!(user: @other, channel: @channel, content: "<div>Theirs</div>", send_at: 1.hour.from_now)
    ScheduledMessage.create!(user: @user, channel: @channel, content: "<div>Cancelled</div>", send_at: 1.hour.from_now).cancel!
    ScheduledMessage.create!(user: @user, channel: @channel, content: "<div>Sent</div>", send_at: 1.hour.from_now)
      .update_columns(sent_at: Time.current)
    left = create_channel("scheduled-api-left")
    ChannelMembership.create!(user: @user, channel: left)
    ScheduledMessage.create!(user: @user, channel: left, content: "<div>Left</div>", send_at: 1.hour.from_now)
    ChannelMembership.where(user: @user, channel: left).delete_all

    elsewhere_org = Organization.create!(name: "Scheduled Api Elsewhere")
    @created_objects << elsewhere_org
    OrganizationMembership.create!(user: @user, organization: elsewhere_org, role: "member")
    elsewhere = Channel.create!(name: "scheduled-api-elsewhere-org", organization: elsewhere_org, created_by: @user)
    @created_objects << elsewhere
    ChannelMembership.create!(user: @user, channel: elsewhere)
    theirs_elsewhere = ScheduledMessage.create!(user: @user, channel: elsewhere, content: "<div>Other org</div>", send_at: 1.hour.from_now)

    list_all

    assert_response :success
    assert_equal [ mine.id ], response.parsed_body["scheduled_messages"].map { |s| s["id"] }

    log_in_as @other
    list_all
    assert_response :success
    assert_equal [ "Theirs" ], response.parsed_body["scheduled_messages"].map { |s| s["excerpt"] }

    # The other organization's list has only its own
    log_in_as @user
    get "/api/v1/scheduled_messages", headers: { "X-Parletto-Organization-Id" => elsewhere_org.id.to_s }, as: :json
    assert_equal [ theirs_elsewhere.id ], response.parsed_body["scheduled_messages"].map { |s| s["id"] }
  end

  test "the organization's list takes the same number of queries for one or many channels" do
    schedule("One")
    one = count_queries { list_all }

    3.times do |i|
      channel = create_channel("scheduled-api-many-#{i}")
      ChannelMembership.create!(user: @user, channel: channel)
      schedule("Many #{i}", channel: channel)
      dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm)
      @created_objects << dm
      ChannelMembership.create!(user: @user, channel: dm)
      ChannelMembership.create!(user: @other, channel: dm)
      schedule("DM #{i}", channel: dm)
    end
    many = count_queries { list_all }

    assert_equal 7, response.parsed_body["scheduled_messages"].size
    assert_operator many, :<=, one + 2, "the DMs' members in one go (memberships, users), none per row"
  end

  test "the organization's list needs a login" do
    delete session_path
    list_all
    assert_response :unauthorized
  end

  # Cache hits too: the test query cache outlives a request
  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end
end
