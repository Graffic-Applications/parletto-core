require "test_helper"

# PCORE-373: with a bot token, PATCH /api/v1/channels/:channel_id/messages/:id/thread/mute
# toggles the bot's ThreadParticipation#muted, as it does for a member, so an
# agent stops counting replies on a ticket thread it has finished. Muted, a
# reply no longer bumps new_reply_count on GET /api/v1/threads unless it
# @mentions the bot; unmuted, replies count again.
class BotThreadMuteTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-mute-owner@example.com", "Mute Owner")
    @organization = create_organization("Bot Mute Org")
    @member = create_user("bot-mute-member@example.com", "Mute Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-mute-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Mute bot")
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

  def toggle_mute(message, channel: message.channel)
    patch "/api/v1/channels/#{channel.id}/messages/#{message.id}/thread/mute", headers: auth, as: :json
  end

  def new_reply_count
    get "/api/v1/threads", headers: auth, as: :json
    assert_response :success
    response.parsed_body["threads"].sole["new_reply_count"]
  end

  def channel_badge
    @bot.user.channel_memberships.find_by!(channel: @channel).unread_count
  end

  test "a bot mutes a thread it replied to: replies stop counting, and unmuting counts them again" do
    ticket = root_in(@channel, "Ticket: the deploy is stuck")
    bot_reply(ticket, "Fixed, closing")
    reply(ticket, "Thanks!", at: 1.minute.from_now)
    assert_equal 1, new_reply_count
    # A thread-only reply never reaches a bot's channel badge, muted or not:
    # ThreadReplyService bumps it only for broadcast recipients, which a bot
    # (in no organization) isn't. Muting doesn't touch it either.
    badge = channel_badge

    toggle_mute(ticket)
    assert_response :success
    assert_equal({ "success" => true, "muted" => true }, response.parsed_body)
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert ThreadParticipation.find_by!(user: @bot.user, root_message: ticket).muted

    reply(ticket, "One more thing", at: 2.minutes.from_now)
    reply(ticket, "And another", at: 3.minutes.from_now)
    assert_equal 1, new_reply_count
    assert_equal badge, channel_badge

    toggle_mute(ticket)
    assert_response :success
    assert_equal({ "success" => true, "muted" => false }, response.parsed_body)

    reply(ticket, "Back again", at: 4.minutes.from_now)
    assert_equal 2, new_reply_count
    assert_equal badge, channel_badge
  end

  test "a reply also sent to the channel isn't a new reply in a muted thread, but counts in the channel" do
    ticket = root_in(@channel, "Ticket: the build is red")
    bot_reply(ticket, "Fixed")
    toggle_mute(ticket)
    assert_response :success
    badge = channel_badge

    # The channel's own count (UnreadTracker) goes by the channel's mute
    travel_to(1.minute.from_now) do
      message = Message.new(content: "<div>Red again</div>")
      message.also_in_channel = true
      assert ThreadReplyService.create(message: message, user: @member, channel: @channel,
        root_message: ticket, organization: @organization).success
    end
    assert_equal 0, new_reply_count
    assert_equal badge + 1, channel_badge
  end

  test "a muted thread still counts an @mention of the bot, as for people" do
    ticket = root_in(@channel, "Ticket: slow page")
    bot_reply(ticket, "Done")
    toggle_mute(ticket)
    assert_response :success

    travel_to(1.minute.from_now) do
      message = Message.new(content: "<div><span class=\"mention\">@Mute bot</span> it is back</div>")
      message.mentions.build(user: @bot.user)
      assert ThreadReplyService.create(message: message, user: @member, channel: @channel,
        root_message: ticket, organization: @organization).success
    end
    assert_equal 1, new_reply_count
  end

  test "muting from a reply mutes its whole thread" do
    ticket = root_in(@channel, "Ticket: flaky test")
    bot_reply(ticket, "Which one?")
    last = reply(ticket, "The login one", at: 1.minute.from_now)

    toggle_mute(last)
    assert_response :success
    assert ThreadParticipation.find_by!(user: @bot.user, root_message: ticket).muted
    assert_not ThreadParticipation.exists?(user: @bot.user, root_message: last)
  end

  test "a thread the bot isn't in yet is followed first, as for a member" do
    other = root_in(@channel, "Not the bot's thread")
    reply(other, "Someone else's reply", at: 1.minute.from_now)

    toggle_mute(other)
    assert_response :success
    assert_equal({ "success" => true, "muted" => false }, response.parsed_body)

    toggle_mute(other)
    assert_equal({ "success" => true, "muted" => true }, response.parsed_body)
  end

  test "muting only changes the bot's own participation" do
    ticket = root_in(@channel, "Ticket: broken link")
    bot_reply(ticket, "Fixed")
    member_participation = ThreadParticipation.find_by!(user: @member, root_message: ticket)

    toggle_mute(ticket)
    assert_response :success
    assert_not member_participation.reload.muted
  end

  test "a bot mutes a thread in a DM it is in" do
    dm = Channel.find_or_create_dm([ @user.id, @bot.user_id ], @organization)
    root = root_in(dm, "Remind me later", user: @user)
    reply(root, "Sure", user: @bot.user, at: 1.minute.from_now)

    toggle_mute(root)
    assert_response :success
    assert_equal true, response.parsed_body["muted"]
  end

  test "a channel the bot isn't in or a message from another channel is a 404" do
    outside = create_channel("bot-mute-outside")
    @member.ensure_membership_in(outside)
    root = root_in(outside, "Not for bots")

    toggle_mute(root)
    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)

    toggle_mute(root, channel: @channel)
    assert_response :not_found
    assert_not ThreadParticipation.exists?(user: @bot.user, root_message: root)
  end

  test "another organization's thread is a 404, even with a membership there" do
    other_owner = create_user("bot-mute-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Mute Elsewhere")
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "mute-elsewhere-room", organization: other_org, created_by: other_owner)
    other_owner.ensure_membership_in(foreign)
    @bot.user.ensure_membership_in(foreign)
    root = root_in(foreign, "Theirs", user: other_owner)

    toggle_mute(root)
    assert_response :not_found
    assert_not ThreadParticipation.exists?(user: @bot.user, root_message: root)
  end

  test "a deleted root is a 404, from the root or a reply" do
    ticket = root_in(@channel, "Ticket: gone")
    bot_reply(ticket, "On it")
    last = reply(ticket, "Never mind", at: 1.minute.from_now)
    ticket.update!(deleted_at: Time.current)

    toggle_mute(ticket)
    assert_response :not_found
    toggle_mute(last)
    assert_response :not_found
    assert_not ThreadParticipation.find_by!(user: @bot.user, root_message: ticket).muted
  end
end
