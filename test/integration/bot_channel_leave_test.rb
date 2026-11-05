require "test_helper"

# PCORE-354: a bot leaves a channel it is in with the endpoint people use,
# under the same rules: the channel drops out of its list and event feed and
# out of the members list, with the same audit event and no system message.
# A DM with a bot stays, and a channel it isn't in is a 404.
class BotChannelLeaveTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-leave-owner@example.com", "Olive Owner")
    @member = create_user("bot-leave-member@example.com", "Mia Member")
    @organization = create_organization("Bot Leave Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("leave-room")
    [ @user, @member ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Project bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
    @start = @channel.messages.create!(user: @member, content: "<div>Kickoff</div>")
  end

  def auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  def leave(channel = @channel)
    delete "/api/v1/channels/#{channel.id}/leave", headers: auth, as: :json
  end

  def bot_channel_ids
    get "/api/v1/channels", headers: auth, as: :json
    response.parsed_body["channels"].map { |c| c["id"] }
  end

  def feed_channel_ids
    get "/api/v1/bot/events", params: { after_id: @start.id }, headers: auth, as: :json
    assert_response :success
    response.parsed_body["events"].map { |e| e["channel_id"] }
  end

  NOT_FOUND = { "success" => false, "errors" => [ "Resource not found" ] }.freeze

  test "a bot leaves its channel: gone from its list, its feed and the members list" do
    @channel.messages.create!(user: @member, content: "<div>Before</div>")
    assert_includes bot_channel_ids, @channel.id
    assert_includes feed_channel_ids, @channel.id

    assert_no_difference -> { Message.count } do
      leave
    end

    assert_response :success
    assert_equal({ "success" => true, "message" => "You've left #leave-room" }, response.parsed_body)
    assert_not @channel.channel_memberships.exists?(user: @bot.user)

    @channel.messages.create!(user: @member, content: "<div>After</div>")
    assert_not_includes bot_channel_ids, @channel.id
    assert_empty feed_channel_ids

    get "/api/v1/channels/#{@channel.id}", headers: auth, as: :json
    assert_response :not_found

    log_in_as @member
    get "/api/v1/channels/#{@channel.id}/members", as: :json
    assert_response :success
    assert_not_includes response.body, "Project bot"
  end

  test "leaving records the channel_member_removed audit event a person's leave does" do
    secret = Channel.create!(name: "leave-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << secret
    ChannelMembership.create!(user: @user, channel: secret)
    @bot.user.ensure_membership_in(secret)

    assert_difference -> { AuditEvent.where(action: "channel_member_removed").count }, 1 do
      leave(secret)
    end

    assert_response :success
    event = AuditEvent.where(action: "channel_member_removed").last
    assert_equal [ @bot.user, secret ], [ event.actor, event.target ]
    assert_equal({ "channel_name" => "leave-secret", "user_name" => "Project bot", "user_id" => @bot.user_id, "self" => true }, event.metadata)
  end

  test "a bot can't leave a DM, which stays as it is" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    [ @member, @bot.user ].each { |user| user.ensure_membership_in(dm) }

    leave(dm)

    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "A bot can't leave a DM" ] }, response.parsed_body)
    assert_equal [ @member.id, @bot.user_id ].sort, dm.reload.users.ids.sort
    assert_includes bot_channel_ids, dm.id
  end

  test "a channel the bot isn't in, an archived one and a missing one are a 404" do
    lobby = create_channel("leave-lobby")
    ChannelMembership.create!(user: @user, channel: lobby)
    archived = create_channel("leave-archived")
    @bot.user.ensure_membership_in(archived)
    archived.update!(archived_at: Time.current)

    [ lobby, archived ].each do |channel|
      leave(channel)
      assert_response :not_found
      assert_equal NOT_FOUND, response.parsed_body
    end
    assert archived.channel_memberships.exists?(user: @bot.user)

    delete "/api/v1/channels/0/leave", headers: auth, as: :json
    assert_response :not_found
    assert_equal NOT_FOUND, response.parsed_body
  end

  test "leaving counts as a write" do
    leave

    assert_response :success
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end
end
