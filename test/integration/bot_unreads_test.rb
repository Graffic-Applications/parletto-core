require "test_helper"

# PCORE-376: with a bot token, GET /api/v1/unreads lists the channels and DMs
# the bot is in with unread, from its own badges and read points, with the
# JSON and limits a member gets. The organization comes from the token.
class BotUnreadsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-unreads-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot Unreads Org")
    @member = create_user("bot-unreads-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-unreads-room")
    @other_channel = create_channel("bot-unreads-other")
    @quiet_channel = create_channel("bot-unreads-quiet")

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ticket bot")
    @bot.save!
    @token = @bot.token
    [ @channel, @other_channel, @quiet_channel ].each do |channel|
      [ @user, @member, @bot.user ].each { |user| user.ensure_membership_in(channel) }
    end
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def post_in(channel, text, user: @member, at: Time.current)
    travel_to(at) do
      MessageCreationService.create(params: { content: "<div>#{text}</div>" }, user: user, channel: channel,
        organization: channel.organization).tap { |message| assert message.persisted?, message.errors.full_messages.inspect }
    end
  end

  def reply(root, text, user: @member)
    message = Message.new(content: "<div>#{text}</div>")
    result = ThreadReplyService.create(message: message, user: user, channel: root.channel,
      root_message: root, organization: root.channel.organization)
    assert result.success, result.errors.inspect
    message
  end

  def bot_groups
    get "/api/v1/unreads", headers: auth, as: :json
    assert_response :success
    response.parsed_body["groups"]
  end

  def listed_channel_ids
    bot_groups.map { |group| group["id"] }
  end

  test "a bot lists the channels with messages it hasn't read, with counts, as a member sees them" do
    post_in(@channel, "Ticket: the deploy is stuck", at: 3.minutes.ago)
    post_in(@channel, "It fails on CI", at: 2.minutes.ago)
    post_in(@other_channel, "Nightly report is late", at: 1.minute.ago)
    post_in(@quiet_channel, "The bot's own status", user: @bot.user)

    groups = bot_groups
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal [ @other_channel.id, @channel.id ], groups.map { |group| group["id"] }

    room = groups.last
    assert_equal "bot-unreads-room", room["name"]
    assert_equal 2, room["unread_count"]
    assert_equal 0, room["more_count"]
    assert_equal false, room["starred"]
    assert_equal [ "Ticket: the deploy is stuck", "It fails on CI" ], room["messages"].map { |message| message["excerpt"] }
    assert_equal({ "id" => @member.id, "name" => "Mia Member" }, room["messages"].first["user"])
    assert_equal 1, groups.first["unread_count"]

    # The same JSON a person gets for the same unread
    log_in_as @user
    get "/api/v1/unreads", as: :json
    owner_view = response.parsed_body["groups"].find { |group| group["id"] == @channel.id }
    assert_equal owner_view, room
  end

  test "a group lists up to 20 messages with the number of the others" do
    22.times { |i| post_in(@channel, "Message #{i}", at: (30 - i).minutes.ago) }

    group = bot_groups.sole
    assert_equal 22, group["unread_count"]
    assert_equal 20, group["messages"].size
    assert_equal 2, group["more_count"]
  end

  test "a reply in the bot's thread is listed, and marking the thread read takes it off" do
    ticket = post_in(@channel, "Daily status", user: @bot.user, at: 1.hour.ago)
    answer = reply(ticket, "Thanks, looks good")

    # A bot's user is in no organization, but the reply is on its badge
    group = bot_groups.sole
    assert_equal 1, group["unread_count"]
    message = group["messages"].sole
    assert_equal [ answer.id, ticket.id, true ], message.values_at("id", "thread_root_id", "in_thread_only")

    post "/api/v1/channels/#{@channel.id}/messages/#{ticket.id}/mark_read", headers: auth, as: :json
    assert_response :success

    assert_empty bot_groups
    assert_equal 0, @bot.user.channel_memberships.find_by!(channel: @channel).unread_count
  end

  test "the bot's own read point and badge decide, not a person's" do
    post_in(@channel, "For everyone")
    @user.channel_memberships.find_by!(channel: @channel).update!(unread_count: 0, last_read_at: Time.current)

    assert_equal [ @channel.id ], listed_channel_ids

    @bot.user.channel_memberships.find_by!(channel: @channel).update!(unread_count: 0, last_read_at: Time.current)
    assert_empty bot_groups
  end

  test "channels it isn't in, left, muted, archived or in another organization stay out" do
    post_in(@channel, "Visible")

    outside = create_channel("bot-unreads-outside")
    @member.ensure_membership_in(outside)
    post_in(outside, "Not for bots")

    post_in(@other_channel, "Before leaving")
    delete "/api/v1/channels/#{@other_channel.id}/leave", headers: auth, as: :json
    assert_response :success

    post_in(@quiet_channel, "Muted")
    @bot.user.channel_memberships.find_by!(channel: @quiet_channel).update!(notification_level: "muted")

    archived = create_channel("bot-unreads-archived")
    [ @member, @bot.user ].each { |user| user.ensure_membership_in(archived) }
    post_in(archived, "Archived news")
    archived.update_columns(archived_at: Time.current)

    other_owner = create_user("bot-unreads-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Unreads Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "elsewhere-room", organization: other_org, created_by: other_owner)
    @created_objects << foreign
    other_owner.ensure_membership_in(foreign)
    # Even with a membership there, the bot's token is for its own organization
    @bot.user.ensure_membership_in(foreign)
    post_in(foreign, "Theirs", user: other_owner)
    assert_operator @bot.user.channel_memberships.find_by!(channel: foreign).unread_count, :>, 0

    assert_equal [ @channel.id ], listed_channel_ids
  end

  test "marking everything read stays people-only" do
    post_in(@channel, "Unread")

    post "/api/v1/organizations/#{@organization.id}/mark_all_read", headers: auth, as: :json
    assert_response :forbidden
    assert_equal [ @channel.id ], listed_channel_ids
  end
end
