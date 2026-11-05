require "test_helper"

# PCORE-362: with a bot token, GET /api/v1/mentions lists the mentions of the
# bot in channels and DMs it is in, newest first, with the JSON, before cursor
# and page size a person gets. Channels it left, archived or deleted ones and
# deleted messages stay out, and the organization comes from the token.
class BotMentionsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-mentions-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot Mentions Org")
    @member = create_user("bot-mentions-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-mentions-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Triage bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def mention_in(channel, text, user: @bot.user)
    message = Message.create!(user: @member, channel: channel, content: "<div>#{text}</div>")
    Mention.create!(message: message, user: user)
    message
  end

  def bot_mentions(before: nil)
    get "/api/v1/mentions", params: before ? { before: before } : {}, headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  def mentioned_message_ids
    bot_mentions["mentions"].map { |m| m["message_id"] }
  end

  test "a bot lists a person's @mention of it in a channel it is in" do
    log_in_as @member
    post "/api/v1/channels/#{@channel.id}/messages",
      params: { message: { content: "<div><span class=\"mention\">@Triage bot</span> please look</div>" } }, as: :json
    assert_response :success
    message = Message.find(response.parsed_body["message"]["id"])

    body = bot_mentions
    assert_equal false, body["has_more"]
    assert_nil body["next_before"]
    listed = body["mentions"].sole
    assert_equal message.id, listed["message_id"]
    assert_equal @bot.user_id, listed["user_id"]
    assert_equal @channel.id, listed["channel_id"]
    assert_equal({ "id" => @channel.id, "name" => "bot-mentions-room" }, listed["message"]["channel"])
    assert_equal({ "id" => @member.id, "name" => "Mia Member" }, listed["message"]["user"])
    assert_includes listed["message"]["content"], "please look"
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "a bot lists a mention in a DM it is in" do
    log_in_as @member
    post "/api/v1/channels/create_dm", params: { member_ids: [ @bot.user_id ],
      message: { content: "<div><span class=\"mention\">@Triage bot</span> status?</div>" } }, as: :json
    assert_response :success
    dm = Channel.find(response.parsed_body["channel_id"])

    assert_equal [ dm.messages.sole.id ], mentioned_message_ids
  end

  test "a group mention counts when the bot is in the group, as for a person" do
    group = UserGroup.create!(organization: @organization, handle: "ops", name: "Operations")
    group.member_ids = [ @user.id, @bot.user_id ]
    log_in_as @member

    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>@ops please look</div>" } }, as: :json
    assert_response :success
    message = Message.find(response.parsed_body["message"]["id"])

    assert_equal [ message.id ], mentioned_message_ids

    # A group without the bot reaches only its people
    other = UserGroup.create!(organization: @organization, handle: "sales", name: "Sales")
    other.member_ids = [ @user.id ]
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>@sales any news</div>" } }, as: :json
    assert_response :success
    assert_equal [ message.id ], mentioned_message_ids
  end

  # A bot is in no organization, so @channel's mentions leave it out, as they
  # leave out mentions_bot
  test "@channel mentions the people in the channel, not the bot" do
    log_in_as @member
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>@channel standup</div>" } }, as: :json
    assert_response :success
    message = Message.find(response.parsed_body["message"]["id"])
    assert_includes message.mentions.pluck(:user_id), @user.id

    assert_equal [], mentioned_message_ids
  end

  test "mentions from deleted messages and from channels left, archived or deleted stay out" do
    visible = mention_in(@channel, "Still here")
    mention_in(@channel, "Gone").update_columns(deleted_at: Time.current)
    # A channel the bot was never in
    mention_in(create_channel("bot-mentions-elsewhere"), "Not a member")

    left = create_channel("bot-mentions-left")
    @bot.user.ensure_membership_in(left)
    mention_in(left, "Before leaving")
    delete "/api/v1/channels/#{left.id}/leave", headers: auth, as: :json
    assert_response :success

    archived = create_channel("bot-mentions-archived")
    @bot.user.ensure_membership_in(archived)
    mention_in(archived, "Archived")
    archived.update_columns(archived_at: Time.current)

    removed = create_channel("bot-mentions-removed")
    @bot.user.ensure_membership_in(removed)
    mention_in(removed, "Deleted channel")
    removed.update_columns(deleted_at: Time.current)

    # Someone else's mention in the bot's channel
    mention_in(@channel, "For Mia", user: @user)

    assert_equal [ visible.id ], mentioned_message_ids
  end

  test "a deleted message drops out of the list" do
    message = mention_in(@channel, "Please deploy")
    assert_equal [ message.id ], mentioned_message_ids

    log_in_as @member
    delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
    assert_response :success

    assert_equal [], mentioned_message_ids
  end

  test "the before cursor pages through 60 mentions, newest first" do
    base = 2.days.ago.change(usec: 0)
    # Twenty share one timestamp, so the order falls back to the id
    mentions = 60.times.map do |i|
      message = mention_in(@channel, "Mention #{i}")
      Mention.find_by!(message: message, user: @bot.user).tap do |mention|
        mention.update_columns(created_at: i < 20 ? base : base + i.minutes)
      end
    end
    expected = mentions.sort_by { |m| [ m.created_at, m.id ] }.reverse.map(&:message_id)

    first = bot_mentions
    assert_equal Api::V1::MentionsController::PAGE_SIZE, first["mentions"].length
    assert first["has_more"]

    second = bot_mentions(before: first["next_before"])
    assert_equal 10, second["mentions"].length
    assert_equal false, second["has_more"]
    assert_nil second["next_before"]

    assert_equal expected, (first["mentions"] + second["mentions"]).map { |m| m["message_id"] }
  end

  test "a malformed cursor is a 400 in the bot error shape" do
    get "/api/v1/mentions", params: { before: "nope" }, headers: auth, as: :json

    assert_response :bad_request
    assert_equal({ "success" => false, "errors" => [ "Invalid cursor" ] }, response.parsed_body)
  end

  test "a bot from another organization gets none of these mentions" do
    mention_in(@channel, "For the Triage bot")
    other_organization = Organization.create!(name: "Other Bot Mentions Org")
    @created_objects << other_organization
    other_bot = Bot.build_for(organization: other_organization, created_by: @user, name: "Stranger bot")
    other_bot.save!
    # Even a membership it shouldn't have doesn't reach across organizations
    other_bot.user.ensure_membership_in(@channel)
    mention_in(@channel, "For the stranger", user: other_bot.user)

    get "/api/v1/mentions", headers: { "Authorization" => "Bearer #{other_bot.token}" }, as: :json

    assert_response :success
    assert_equal [], response.parsed_body["mentions"]
  end
end
