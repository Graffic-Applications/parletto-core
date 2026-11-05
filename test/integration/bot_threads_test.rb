require "test_helper"

# PCORE-366: with a bot token, GET /api/v1/threads lists the threads the bot
# started or replied to, in channels and DMs it is still in, with the JSON and
# new reply counts a member gets. The organization comes from the token.
class BotThreadsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-threads-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot Threads Org")
    @member = create_user("bot-threads-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-threads-room")
    @other_channel = create_channel("bot-threads-other")
    [ @user, @member ].each do |user|
      user.ensure_membership_in(@channel)
      user.ensure_membership_in(@other_channel)
    end

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ticket bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
    @bot.user.ensure_membership_in(@other_channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def root_in(channel, text, user: @member, at: 2.hours.ago)
    travel_to(at) do
      MessageCreationService.create(params: { content: "<div>#{text}</div>" }, user: user, channel: channel,
        organization: channel.organization).tap { |message| assert message.persisted?, message.errors.full_messages.inspect }
    end
  end

  def reply(root, text, user: @member, at: Time.current)
    travel_to(at) do
      message = Message.new(content: "<div>#{text}</div>")
      result = ThreadReplyService.create(message: message, user: user, channel: root.channel,
        root_message: root, organization: root.channel.organization)
      assert result.success, result.errors.inspect
      message
    end
  end

  # The bot replies through the API, as an agent does
  def bot_reply(root, text)
    post "/api/v1/channels/#{root.channel_id}/messages/#{root.id}/replies",
      params: { message: { content: "<div>#{text}</div>" } }, headers: auth, as: :json
    assert_response :success
    Message.find(response.parsed_body["message"]["id"])
  end

  def bot_threads
    get "/api/v1/threads", headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  def listed_root_ids
    bot_threads["threads"].map { |thread| thread["root"]["id"] }
  end

  test "a bot lists the threads it replied to and started, newest reply first, as a member sees them" do
    ticket = root_in(@channel, "Ticket: the deploy is stuck")
    bot_answer = bot_reply(ticket, "Looking into it")
    started = root_in(@other_channel, "Nightly report", user: @bot.user, at: 3.hours.ago)
    reply(started, "Thanks", at: 1.hour.ago)
    untouched = root_in(@channel, "Not the bot's thread")
    reply(untouched, "Someone else's reply")

    body = bot_threads
    assert_equal [ ticket.id, started.id ], body["threads"].map { |thread| thread["root"]["id"] }
    assert_equal false, body["has_more"]
    assert_equal 1, body["page"]

    listed = body["threads"].first
    assert_equal({ "id" => @member.id, "name" => "Mia Member" }, listed["root"]["user"])
    assert_equal bot_answer.id, listed["last_reply"]["id"]
    assert_equal({ "id" => @bot.user_id, "name" => "Ticket bot" }, listed["last_reply"]["user"])
    assert_equal "Looking into it", listed["last_reply"]["excerpt"]
    assert_equal 1, listed["reply_count"]
    assert_equal 0, listed["new_reply_count"]
    assert_equal @channel.id, listed["channel"]["id"]
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    # The same JSON a member gets for the same thread
    log_in_as @member
    get "/api/v1/threads", as: :json
    member_view = response.parsed_body["threads"].find { |thread| thread["root"]["id"] == ticket.id }
    assert_equal member_view.except("new_reply_count"), listed.except("new_reply_count")
  end

  test "a person's replies after the bot's count as new replies for the bot" do
    ticket = root_in(@channel, "Ticket: flaky test")
    bot_reply(ticket, "Which one?")
    reply(ticket, "The login one", at: 1.minute.from_now)
    last = reply(ticket, "It fails on CI", at: 2.minutes.from_now)

    listed = bot_threads["threads"].sole
    assert_equal 3, listed["reply_count"]
    assert_equal 2, listed["new_reply_count"]
    assert_equal last.id, listed["last_reply"]["id"]
  end

  # PCORE-369
  test "marking a thread read resets the bot's new replies and its channel badge" do
    ticket = root_in(@channel, "Ticket: flaky test")
    bot_reply(ticket, "Which one?")
    membership = @bot.user.channel_memberships.find_by!(channel: @channel)
    membership.mark_as_read!
    # The channel badge also counts other unread messages, which stay
    3.times { |n| root_in(@channel, "Unrelated #{n}", at: Time.current) }
    reply(ticket, "The login one", at: 1.minute.from_now)
    reply(ticket, "It fails on CI", at: 2.minutes.from_now)
    # The bot wrote in the thread, so its badge counts the replies (PCORE-376)
    assert_equal 5, membership.reload.unread_count
    member_participation = ThreadParticipation.find_by!(user: @member, root_message: ticket)
    member_count = member_participation.unread_count
    assert_equal 2, bot_threads["threads"].sole["new_reply_count"]

    post "/api/v1/channels/#{@channel.id}/messages/#{ticket.id}/mark_read", headers: auth, as: :json
    assert_response :success
    assert_equal({ "success" => true }, response.parsed_body)
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    assert_equal 0, bot_threads["threads"].sole["new_reply_count"]
    assert_equal 3, membership.reload.unread_count
    # The person's own count is untouched
    assert_equal member_count, member_participation.reload.unread_count

    reply(ticket, "Still failing", at: 3.minutes.from_now)
    assert_equal 1, bot_threads["threads"].sole["new_reply_count"]
  end

  # PCORE-377
  test "marking read a thread the bot only opened leaves its channel badge's other messages" do
    ticket = root_in(@channel, "Ticket: flaky test")
    # Opening the thread gives the bot a participation, without writing in it
    post "/api/v1/channels/#{@channel.id}/messages/#{ticket.id}/mark_read", headers: auth, as: :json
    assert_response :success
    membership = @bot.user.channel_memberships.find_by!(channel: @channel)
    membership.mark_as_read!
    3.times { |n| root_in(@channel, "Unrelated #{n}", at: Time.current) }
    2.times { |n| reply(ticket, "Reply #{n}", at: (n + 1).minutes.from_now) }
    participation = ThreadParticipation.find_by!(user: @bot.user, root_message: ticket)
    assert_equal 2, participation.unread_count
    # Thread-only replies in a thread it never wrote in reach no badge
    assert_equal 3, membership.reload.unread_count

    post "/api/v1/channels/#{@channel.id}/messages/#{ticket.id}/mark_read", headers: auth, as: :json
    assert_response :success
    assert_equal 0, participation.reload.unread_count
    assert_equal 3, membership.reload.unread_count
  end

  test "marking a thread read takes a reply also sent to the channel off the bot's badge once" do
    ticket = root_in(@channel, "Ticket: flaky test")
    post "/api/v1/channels/#{@channel.id}/messages/#{ticket.id}/mark_read", headers: auth, as: :json
    membership = @bot.user.channel_memberships.find_by!(channel: @channel)
    membership.mark_as_read!
    root_in(@channel, "Unrelated", at: Time.current)
    travel_to(1.minute.from_now) do
      message = Message.new(content: "<div>Shipped</div>", also_in_channel: true)
      assert ThreadReplyService.create(message: message, user: @member, channel: @channel,
        root_message: ticket, organization: @organization).success
    end
    reply(ticket, "Thread only", at: 2.minutes.from_now)
    assert_equal 2, membership.reload.unread_count

    post "/api/v1/channels/#{@channel.id}/messages/#{ticket.id}/mark_read", headers: auth, as: :json
    assert_equal 1, membership.reload.unread_count
  end

  test "marking a reply read marks its whole thread read" do
    ticket = root_in(@channel, "Ticket: slow page")
    bot_reply(ticket, "Which page?")
    last = reply(ticket, "The dashboard", at: 1.minute.from_now)

    post "/api/v1/channels/#{@channel.id}/messages/#{last.id}/mark_read", headers: auth, as: :json
    assert_response :success
    assert_equal 0, bot_threads["threads"].sole["new_reply_count"]
  end

  test "marking a thread read in a channel the bot isn't in is a 404" do
    outside = create_channel("bot-threads-outside")
    @member.ensure_membership_in(outside)
    root = root_in(outside, "Not for bots")

    post "/api/v1/channels/#{outside.id}/messages/#{root.id}/mark_read", headers: auth, as: :json
    assert_response :not_found
    assert_not ThreadParticipation.exists?(user: @bot.user, root_message: root)

    # A message from another channel the bot is in is a 404 too
    post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/mark_read", headers: auth, as: :json
    assert_response :not_found
  end

  test "a channel the bot left drops out" do
    stays = root_in(@channel, "Stays")
    bot_reply(stays, "Here")
    leaves = root_in(@other_channel, "Goes")
    bot_reply(leaves, "Here too")
    assert_equal [ leaves.id, stays.id ], listed_root_ids

    delete "/api/v1/channels/#{@other_channel.id}/leave", headers: auth, as: :json
    assert_response :success

    assert_equal [ stays.id ], listed_root_ids
  end

  test "another organization's threads never appear" do
    mine = root_in(@channel, "Ours")
    bot_reply(mine, "On it")

    other_owner = create_user("bot-threads-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Threads Elsewhere")
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "elsewhere-room", organization: other_org, created_by: other_owner)
    other_owner.ensure_membership_in(foreign)
    # Even with a membership there, the bot's token is for its own organization
    @bot.user.ensure_membership_in(foreign)
    foreign_root = root_in(foreign, "Theirs", user: other_owner)
    reply(foreign_root, "A reply from the bot's user", user: @bot.user)

    assert_equal [ mine.id ], listed_root_ids
  end

  test "the sidebar's unread count stays people-only" do
    get "/api/v1/threads/unread", headers: auth, as: :json
    assert_response :forbidden
  end
end
