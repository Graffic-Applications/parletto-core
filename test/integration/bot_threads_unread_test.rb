require "test_helper"

# With a bot token, GET /api/v1/threads/unread (the Threads sidebar
# dot) counts the bot's own threads with new replies, in channels and DMs it is
# still in, as it does for a member. The organization comes from the token.
class BotThreadsUnreadTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-threads-unread-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot Threads Unread Org")
    @member = create_user("bot-threads-unread-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-threads-unread-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ticket bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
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
  end

  def unread_threads
    get "/api/v1/threads/unread", headers: auth, as: :json
    assert_response :success
    response.parsed_body["unread_threads"]
  end

  test "a reply in the bot's thread counts until the bot marks it read" do
    ticket = root_in(@channel, "Ticket: the deploy is stuck")
    bot_reply(ticket, "Looking into it")
    assert_equal 0, unread_threads
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    reply(ticket, "Still stuck", at: 1.minute.from_now)
    reply(ticket, "On CI too", at: 2.minutes.from_now)
    # A thread with two new replies is one unread thread
    assert_equal 1, unread_threads
    assert_equal({ "unread_threads" => 1, "unread_mentions" => 0 }, response.parsed_body)

    post "/api/v1/channels/#{@channel.id}/messages/#{ticket.id}/mark_read", headers: auth, as: :json
    assert_response :success
    assert_equal 0, unread_threads
  end

  test "other members' threads and the bot's own replies don't count" do
    others = root_in(@channel, "Not the bot's thread")
    reply(others, "A reply the bot isn't part of", user: @user)
    started = root_in(@channel, "Nightly report", user: @bot.user)
    bot_reply(started, "Adding a detail")

    assert_equal 0, unread_threads
  end

  test "a muted thread is left out" do
    ticket = root_in(@channel, "Ticket: done")
    bot_reply(ticket, "Closed")
    patch "/api/v1/channels/#{@channel.id}/messages/#{ticket.id}/thread/mute", headers: auth, as: :json
    assert_response :success
    assert response.parsed_body["muted"]

    reply(ticket, "Thanks!", at: 1.minute.from_now)
    assert_equal 0, unread_threads
  end

  test "a channel the bot left drops out" do
    ticket = root_in(@channel, "Ticket: slow page")
    bot_reply(ticket, "Which page?")
    reply(ticket, "The dashboard", at: 1.minute.from_now)
    assert_equal 1, unread_threads

    delete "/api/v1/channels/#{@channel.id}/leave", headers: auth, as: :json
    assert_response :success
    assert_equal 0, unread_threads
  end

  test "another organization's threads never count" do
    other_owner = create_user("bot-threads-unread-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Threads Unread Elsewhere")
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "elsewhere-room", organization: other_org, created_by: other_owner)
    other_owner.ensure_membership_in(foreign)
    # Even with a membership there, the bot's token is for its own organization
    @bot.user.ensure_membership_in(foreign)
    foreign_root = root_in(foreign, "Theirs", user: other_owner)
    reply(foreign_root, "A reply from the bot's user", user: @bot.user, at: 1.minute.ago)
    reply(foreign_root, "A new reply", user: other_owner)
    assert_equal 1, ThreadParticipation.find_by!(user: @bot.user, root_message: foreign_root).unread_count

    assert_equal 0, unread_threads
  end

  test "the count matches a member's for the same threads" do
    ticket = root_in(@channel, "Ticket: flaky test")
    bot_reply(ticket, "Which one?")
    reply(ticket, "The login one", user: @user, at: 1.minute.from_now)
    assert_equal 1, unread_threads

    log_in_as @member
    get "/api/v1/threads/unread", as: :json
    assert_equal({ "unread_threads" => 1, "unread_mentions" => 0 }, response.parsed_body)
  end
end
