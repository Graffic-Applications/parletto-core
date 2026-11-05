require "test_helper"

# PCORE-381: with a bot token, POST .../messages/:id/mark_unread moves the
# bot's own read point back to a message, as "Mark unread" does for a member,
# so an agent can flag an instruction to come back to. Only the bot's badge
# and its All unreads change.
class BotMarkUnreadTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-unread-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot Mark Unread Org")
    @member = create_user("bot-unread-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-mark-unread-room")

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ticket bot")
    @bot.save!
    @token = @bot.token
    [ @user, @member, @bot.user ].each { |user| user.ensure_membership_in(@channel) }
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

  def mark_unread(message, channel: @channel)
    post "/api/v1/channels/#{channel.id}/messages/#{message.id}/mark_unread", headers: auth, as: :json
  end

  def read_all(user, channel = @channel)
    user.channel_memberships.find_by!(channel: channel).update!(unread_count: 0, last_read_at: Time.current)
  end

  def bot_groups
    get "/api/v1/unreads", headers: auth, as: :json
    assert_response :success
    response.parsed_body["groups"]
  end

  test "a bot marks a message unread: its badge and All unreads show it, a person's counts don't change" do
    instruction = post_in(@channel, "Deploy the fix after review", at: 3.minutes.ago)
    post_in(@channel, "Review is under way", at: 2.minutes.ago)
    post_in(@channel, "On it", user: @bot.user, at: 1.minute.ago)
    [ @user, @member, @bot.user ].each { |user| read_all(user) }
    assert_empty bot_groups

    mark_unread(instruction)
    assert_response :success
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    # The instruction and the person's reply after it; the bot's own doesn't count
    body = response.parsed_body
    assert_equal true, body["success"]
    assert_equal 2, body["unread_count"]
    bot_membership = @bot.user.channel_memberships.find_by!(channel: @channel)
    assert_equal 2, bot_membership.unread_count
    assert_operator bot_membership.last_read_at, :<, instruction.created_at
    assert_equal bot_membership.last_read_at.iso8601, body["last_read_at"]

    group = bot_groups.sole
    assert_equal @channel.id, group["id"]
    assert_equal 2, group["unread_count"]
    assert_equal [ "Deploy the fix after review", "Review is under way" ], group["messages"].map { |message| message["excerpt"] }

    [ @user, @member ].each do |person|
      membership = person.channel_memberships.find_by!(channel: @channel)
      assert_equal 0, membership.unread_count, person.name
      assert_operator membership.last_read_at, :>, instruction.created_at, person.name
    end
  end

  test "a bot marks a message unread in a DM it is in" do
    dm = Channel.find_or_create_dm([ @user.id, @bot.user_id ], @organization)
    message = post_in(dm, "Remind me about the invoices", user: @user)
    read_all(@bot.user, dm)
    read_all(@user, dm)

    mark_unread(message, channel: dm)
    assert_response :success
    assert_equal 1, response.parsed_body["unread_count"]
    assert_equal [ dm.id ], bot_groups.map { |group| group["id"] }
    assert_equal 0, @user.channel_memberships.find_by!(channel: dm).unread_count
  end

  test "a reply only in a thread or a deleted message can't be marked, as for a member" do
    root = post_in(@channel, "Ticket")
    reply = Message.new(content: "<div>Thread only</div>")
    assert ThreadReplyService.create(message: reply, user: @member, channel: @channel,
      root_message: root, organization: @organization).success
    gone = post_in(@channel, "Oops")
    gone.update!(deleted_at: Time.current)

    [ reply, gone ].each do |message|
      mark_unread(message)
      assert_response :not_found
      assert_equal false, response.parsed_body["success"]
    end
  end

  test "a channel the bot isn't in or in another organization is a 404" do
    outside = create_channel("bot-mark-unread-outside")
    @member.ensure_membership_in(outside)
    not_for_bots = post_in(outside, "Not for bots")

    other_owner = create_user("bot-unread-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Mark Unread Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "elsewhere-room", organization: other_org, created_by: other_owner)
    @created_objects << foreign
    other_owner.ensure_membership_in(foreign)
    # Even with a membership there, the bot's token is for its own organization
    @bot.user.ensure_membership_in(foreign)
    theirs = post_in(foreign, "Theirs", user: other_owner)
    read_all(@bot.user, foreign)

    [ [ outside, not_for_bots ], [ foreign, theirs ], [ @channel, not_for_bots ] ].each do |channel, message|
      mark_unread(message, channel: channel)
      assert_response :not_found, "##{channel.name}"
      assert_equal false, response.parsed_body["success"]
    end
    assert_equal 0, @bot.user.channel_memberships.find_by!(channel: foreign).unread_count
    assert_nil @bot.user.channel_memberships.find_by(channel: outside)
  end
end
