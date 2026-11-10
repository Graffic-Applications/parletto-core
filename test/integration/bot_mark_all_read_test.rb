require "test_helper"

# PCORE-386: with a bot token, POST /api/v1/organizations/:id/mark_all_read
# clears the bot's own badges and read points in every channel, DM and
# thread it is in, in its own organization, as "Mark all read" does for a
# member. Another organization is a 404.
class BotMarkAllReadTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-mark-all-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot Mark All Org")
    @member = create_user("bot-mark-all-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-mark-all-room")
    @other_channel = create_channel("bot-mark-all-other")

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ticket bot")
    @bot.save!
    [ @channel, @other_channel ].each do |channel|
      [ @user, @member, @bot.user ].each { |user| user.ensure_membership_in(channel) }
    end
    @dm = Channel.find_or_create_dm([ @member.id, @bot.user.id ], @organization)
  end

  def auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  def post_in(channel, text, user: @member)
    MessageCreationService.create(params: { content: "<div>#{text}</div>" }, user: user, channel: channel,
      organization: channel.organization).tap { |message| assert message.persisted?, message.errors.full_messages.inspect }
  end

  def reply(root, text, user: @member)
    message = Message.new(content: "<div>#{text}</div>")
    result = ThreadReplyService.create(message: message, user: user, channel: root.channel,
      root_message: root, organization: root.channel.organization)
    assert result.success, result.errors.inspect
    message
  end

  def mark_all_read(organization = @organization)
    post "/api/v1/organizations/#{organization.id}/mark_all_read", headers: auth, as: :json
  end

  def bot_membership(channel)
    @bot.user.channel_memberships.find_by!(channel: channel)
  end

  test "a bot clears its channels, DMs and threads, and the unreads page is empty" do
    post_in(@channel, "Ticket: the deploy is stuck")
    post_in(@other_channel, "Nightly report is late")
    post_in(@dm, "Can you look at this?")
    ticket = post_in(@other_channel, "Daily status", user: @bot.user)
    reply(ticket, "Thanks, looks good")
    thread = ThreadParticipation.find_by!(user: @bot.user, root_message: ticket)
    assert_operator thread.unread_count, :>, 0
    assert_operator bot_membership(@dm).unread_count, :>, 0

    get "/api/v1/unreads", headers: auth, as: :json
    assert_not_empty response.parsed_body["groups"]
    member_counts = @member.channel_memberships.where(channel: [ @channel, @other_channel, @dm ]).pluck(:id, :unread_count, :last_read_at)
    owner_counts = @user.channel_memberships.where(channel: [ @channel, @other_channel ]).pluck(:id, :unread_count, :last_read_at)

    travel 1.minute do
      mark_all_read
      assert_response :no_content
      assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    end

    [ @channel, @other_channel, @dm ].each do |channel|
      membership = bot_membership(channel)
      assert_equal 0, membership.unread_count, "#{channel.name} still unread"
      assert_operator membership.last_read_at, :>, ticket.created_at
    end
    assert_equal 0, thread.reload.unread_count

    get "/api/v1/unreads", headers: auth, as: :json
    assert_response :success
    assert_empty response.parsed_body["groups"]

    # Only the bot's memberships change
    assert_equal member_counts, @member.channel_memberships.where(channel: [ @channel, @other_channel, @dm ]).pluck(:id, :unread_count, :last_read_at)
    assert_equal owner_counts, @user.channel_memberships.where(channel: [ @channel, @other_channel ]).pluck(:id, :unread_count, :last_read_at)
  end

  test "another organization is a 404 and nothing changes" do
    other_owner = create_user("bot-mark-all-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Mark All Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "elsewhere-room", organization: other_org, created_by: other_owner)
    @created_objects << foreign
    other_owner.ensure_membership_in(foreign)
    # Even with a membership there, the bot's token is for its own organization
    @bot.user.ensure_membership_in(foreign)
    post_in(foreign, "Theirs", user: other_owner)
    post_in(@channel, "Ours")

    mark_all_read(other_org)
    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
    assert_operator bot_membership(foreign).unread_count, :>, 0
    assert_operator bot_membership(@channel).unread_count, :>, 0

    post "/api/v1/organizations/0/mark_all_read", headers: auth, as: :json
    assert_response :not_found
  end

  test "the rest of the organizations API stays people-only" do
    get "/api/v1/organizations/#{@organization.id}", headers: auth, as: :json
    assert_response :forbidden
    get "/api/v1/organizations/#{@organization.id}/members", headers: auth, as: :json
    assert_response :forbidden
  end
end
