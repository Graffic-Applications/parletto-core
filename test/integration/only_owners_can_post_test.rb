require "test_helper"

# Announcement channels. With only_owners_can_post on, every way
# of posting to the channel timeline answers 403 for a member and works for an
# organization owner. Members still react and reply in threads, and incoming
# webhooks (set up by an owner) keep posting.
class OnlyOwnersCanPostTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("announce-owner@example.com", "Announce Owner")
    @member = create_user("announce-member@example.com", "Announce Member")
    @organization = create_organization("Announce Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    @channel = create_channel("announcements")
    @other = create_channel("announce-chatter")
    [ @channel, @other ].each do |channel|
      [ @user, @member ].each { |user| ChannelMembership.create!(user: user, channel: channel) }
    end
    @channel.update!(only_owners_can_post: true)

    @announcement = Message.create!(user: @user, channel: @channel, content: "<div>Office closed Friday</div>")
    @chatter = Message.create!(user: @member, channel: @other, content: "<div>Worth sharing</div>")
  end

  def post_message(content = "<div>Hello</div>", channel: @channel)
    post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: content } }, as: :json
  end

  def reply(also_in_channel: false)
    post "/api/v1/channels/#{@channel.id}/messages/#{@announcement.id}/replies",
      params: { message: { content: "<div>Thanks!</div>", also_in_channel: also_in_channel } }, as: :json
  end

  def schedule(**thread)
    post "/api/v1/channels/#{@channel.id}/scheduled_messages",
      params: { content: "<div>Later</div>", send_at: 1.hour.from_now.iso8601, **thread }, as: :json
  end

  def forward
    post "/api/v1/messages/#{@chatter.id}/forward", params: { channel_id: @channel.id, comment: "FYI" }, as: :json
  end

  def create_poll
    post "/api/v1/channels/#{@channel.id}/polls",
      params: { poll: { question: "Lunch?", options: [ "Pizza", "Tacos" ] } }, as: :json
  end

  def assert_refused
    assert_response :forbidden
    assert_equal [ "Only organization owners can post in this channel." ], response.parsed_body["errors"]
  end

  # --- Members ------------------------------------------------------------------

  test "a member can't post a message" do
    log_in_as @member

    assert_no_difference "Message.count" do
      post_message
    end
    assert_refused
  end

  test "a member can't post a slash command's message either" do
    log_in_as @member

    # /shrug and /me are sent by the composer as ordinary messages
    assert_no_difference "Message.count" do
      post_message("<div>is stepping out ¯\\_(ツ)_/¯</div>")
    end
    assert_refused
  end

  test "a member can't schedule a message" do
    log_in_as @member

    assert_no_difference "ScheduledMessage.count" do
      schedule
    end
    assert_refused
  end

  test "a member schedules a thread reply, but not one also sent to the channel" do
    log_in_as @member

    assert_no_difference "ScheduledMessage.count" do
      schedule(thread_root_id: @announcement.id, also_in_channel: true)
    end
    assert_refused

    schedule(thread_root_id: @announcement.id)
    assert_response :created
    scheduled = ScheduledMessage.sole
    travel 2.hours do
      SendScheduledMessagesJob.perform_now(scheduled)
    end
    assert_equal @announcement, scheduled.reload.message.thread_root
  end

  test "a member can't forward a message into it" do
    log_in_as @member

    assert_no_difference "Message.count" do
      forward
    end
    assert_refused
  end

  test "a member can't create a poll" do
    log_in_as @member

    assert_no_difference [ "Message.count", "Poll.count" ] do
      create_poll
    end
    assert_refused
  end

  test "a member can't also send a thread reply to the channel" do
    log_in_as @member

    assert_no_difference "Message.count" do
      reply(also_in_channel: true)
    end
    assert_refused
  end

  test "a member still replies in a thread" do
    log_in_as @member

    assert_difference "@announcement.replies.count", 1 do
      reply
    end
    assert_response :success
    assert_not response.parsed_body.dig("message", "also_in_channel")
  end

  test "a member still reacts" do
    log_in_as @member

    post "/api/v1/channels/#{@channel.id}/messages/#{@announcement.id}/reactions", params: { emoji: "🎉" }, as: :json

    assert_response :success
    assert @announcement.reactions.exists?(user: @member, emoji: "🎉")
  end

  test "a member posts as usual in a channel without the setting" do
    log_in_as @member

    post_message(channel: @other)

    assert_response :success
  end

  test "a scheduled message is cancelled unsent once the channel only lets owners post" do
    @channel.update!(only_owners_can_post: false)
    log_in_as @member
    schedule
    assert_response :created
    scheduled = ScheduledMessage.find(response.parsed_body.dig("scheduled_message", "id"))

    @channel.update!(only_owners_can_post: true)
    travel 2.hours do
      assert_no_difference "Message.count" do
        SendScheduledMessagesJob.perform_now(scheduled)
      end
    end
    assert scheduled.reload.cancelled_at.present?
  end

  test "a member can't send a scheduled message now once the channel only lets owners post" do
    @channel.update!(only_owners_can_post: false)
    log_in_as @member
    schedule
    scheduled_id = response.parsed_body.dig("scheduled_message", "id")
    @channel.update!(only_owners_can_post: true)

    assert_no_difference "Message.count" do
      post "/api/v1/scheduled_messages/#{scheduled_id}/send_now", as: :json
    end
    assert_refused
  end

  test "a member's poll still gets its results when the channel later only lets owners post" do
    @channel.update!(only_owners_can_post: false)
    log_in_as @member
    post "/api/v1/channels/#{@channel.id}/polls",
      params: { poll: { question: "Lunch?", options: [ "Pizza", "Tacos" ], duration_minutes: 60 } }, as: :json
    assert_response :success
    poll = Poll.find(response.parsed_body.dig("message", "poll", "id"))
    @channel.update!(only_owners_can_post: true)

    travel 2.hours do
      assert_difference "@channel.messages.count", 1 do
        ClosePollsJob.perform_now(poll)
      end
    end
  end

  # --- Owners -------------------------------------------------------------------

  test "an owner posts a message" do
    log_in_as @user

    assert_difference "Message.count", 1 do
      post_message
    end
    assert_response :success
  end

  test "an owner schedules a message" do
    log_in_as @user

    schedule

    assert_response :created
  end

  test "an owner forwards a message into it" do
    log_in_as @user

    forward

    assert_response :created
  end

  test "an owner creates a poll" do
    log_in_as @user

    assert_difference "Poll.count", 1 do
      create_poll
    end
    assert_response :success
  end

  test "an owner also sends a thread reply to the channel" do
    log_in_as @user

    reply(also_in_channel: true)

    assert_response :success
    assert response.parsed_body.dig("message", "also_in_channel")
  end

  # --- Webhooks -----------------------------------------------------------------

  test "an incoming webhook still posts" do
    webhook = IncomingWebhook.new(organization: @organization, channel: @channel, created_by: @user, name: "Deploy bot")
    token = webhook.generate_token
    webhook.save!

    assert_difference "@channel.messages.count", 1 do
      post "/hooks/#{token}", params: { text: "Deployed" }, as: :json
    end
    assert_response :created
  end

  # --- The setting --------------------------------------------------------------

  test "an owner turns it on and off, and members are told" do
    log_in_as @user

    patch "/api/v1/channels/#{@other.id}", params: { only_owners_can_post: true }, as: :json
    assert_response :success
    assert response.parsed_body.dig("channel", "only_owners_can_post")
    assert @other.reload.only_owners_can_post?

    patch "/api/v1/channels/#{@other.id}", params: { only_owners_can_post: false }, as: :json
    assert_response :success
    assert_not @other.reload.only_owners_can_post?
  end

  test "a member can't change it, even in a public channel they can rename" do
    log_in_as @member

    patch "/api/v1/channels/#{@channel.id}", params: { only_owners_can_post: false }, as: :json

    assert_response :forbidden
    assert @channel.reload.only_owners_can_post?
  end

  test "it can't be turned on in a DM" do
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    log_in_as @user

    patch "/api/v1/channels/#{dm.id}", params: { only_owners_can_post: true }, as: :json

    assert_response :forbidden
    assert_not dm.reload.only_owners_can_post?
  end

  test "the channel shows the setting" do
    log_in_as @member

    get "/api/v1/channels/#{@channel.id}", as: :json

    assert_response :success
    assert_equal true, response.parsed_body.dig("channel", "only_owners_can_post")
  end
end
