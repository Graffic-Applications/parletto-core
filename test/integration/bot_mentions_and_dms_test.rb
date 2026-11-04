require "test_helper"

# PCORE-296: people can @mention a bot in the channels it is in and open a DM
# with a bot they share a channel with. The bot reads both through its usual
# API: mentions_bot marks what is addressed to it. Revoking the bot leaves its
# DMs read-only.
class BotMentionsAndDmsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-dm-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot DM Org")
    @member = create_user("bot-dm-member@example.com", "Mia Member")
    @colleague = create_user("bot-dm-colleague@example.com", "Carl Colleague")
    @guest = create_user("bot-dm-guest@example.com", "Gail Guest")
    [ @member, @colleague ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")

    @channel = create_channel("agent-room")
    [ @user, @member, @guest ].each { |user| user.ensure_membership_in(@channel) }
    @other_channel = create_channel("elsewhere")
    [ @user, @member, @colleague ].each { |user| user.ensure_membership_in(@other_channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Spar agent")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def bot_auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def mention(name, text = "please look")
    "<div><span class=\"mention\">@#{name}</span> #{text}</div>"
  end

  def names(json)
    json.map { |member| member["name"] }
  end

  # --- The mention picker ------------------------------------------------------

  test "the mention picker lists the bot in its channel, marked as a bot, and not elsewhere" do
    log_in_as @member

    get "/api/v1/channels/#{@channel.id}/members", as: :json
    assert_response :success
    bot = response.parsed_body.find { |member| member["id"] == @bot.user_id }
    assert_equal "Spar agent", bot["name"]
    assert bot["bot"]
    assert_not response.parsed_body.find { |member| member["id"] == @user.id }["bot"]

    get "/api/v1/channels/#{@other_channel.id}/members", as: :json
    assert_response :success
    assert_not_includes names(response.parsed_body), "Spar agent"

    # The DM composer's and Add people's list is people only
    get "/api/v1/channels/dm_members", as: :json
    assert_response :success
    assert_not_includes names(response.parsed_body), "Spar agent"
  end

  # --- Mentions -------------------------------------------------------------------

  test "a mention of the bot is saved and marks the message for the bot, without pulling it into a thread" do
    log_in_as @member
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: mention("Spar agent") } }, as: :json
    assert_response :success
    message = Message.find(response.parsed_body["message"]["id"])
    # A person's JSON has no mentions_bot
    assert_not response.parsed_body["message"].key?("mentions_bot")
    plain = @channel.messages.create!(user: @member, content: "<div>Not for the bot</div>")

    assert_equal [ @bot.user_id ], message.mentions.pluck(:user_id)
    assert_not ThreadParticipation.exists?(user: @bot.user)

    get "/api/v1/channels/#{@channel.id}/messages", headers: bot_auth, as: :json
    assert_response :success
    marks = response.parsed_body["messages"].to_h { |m| [ m["id"], m["mentions_bot"] ] }
    assert_equal true, marks[message.id]
    assert_equal false, marks[plain.id]

    get "/api/v1/channels/#{@channel.id}/messages", params: { after_id: message.id - 1 }, headers: bot_auth, as: :json
    assert_equal [ true, false ], response.parsed_body["messages"].map { |m| m["mentions_bot"] }
  end

  test "a mention in a thread reply marks it too" do
    root = @channel.messages.create!(user: @bot.user, content: "<div>Deployed</div>")
    log_in_as @guest
    post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
      params: { message: { content: mention("Spar agent", "thanks") } }, as: :json
    assert_response :success
    reply = Message.find(response.parsed_body["message"]["id"])

    get "/api/v1/bot/events", params: { after_id: root.id }, headers: bot_auth, as: :json
    assert_response :success
    event = response.parsed_body["events"].sole
    assert_equal reply.id, event["id"]
    assert event["mentions_bot"]
  end

  test "a bot outside the channel, or revoked, is not mentioned" do
    other = Bot.build_for(organization: @organization, created_by: @user, name: "Other agent")
    other.save!
    other.user.ensure_membership_in(@other_channel)

    log_in_as @member
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: mention("Other agent") } }, as: :json
    assert_response :success
    assert_empty Message.find(response.parsed_body["message"]["id"]).mentions
    assert_not other.user.channel_memberships.exists?(channel: @channel)

    @bot.revoke!
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: mention("Spar agent") } }, as: :json
    assert_response :success
    assert_empty Message.find(response.parsed_body["message"]["id"]).mentions
    assert_not @bot.user.channel_memberships.exists?(channel: @channel)
  end

  # --- DMs ------------------------------------------------------------------------

  test "the New DM picker lists bots only for people who share a channel with them" do
    log_in_as @member
    get "/api/v1/channels/dm_members", params: { include_bots: "true" }, as: :json
    assert_response :success
    bot = response.parsed_body.find { |member| member["id"] == @bot.user_id }
    assert bot["bot"]
    assert_includes names(response.parsed_body), "Carl Colleague"

    # Owners see people's emails, not the bot's placeholder
    log_in_as @user
    get "/api/v1/channels/dm_members", params: { include_bots: "true" }, as: :json
    bot = response.parsed_body.find { |member| member["id"] == @bot.user_id }
    assert_equal({ "id" => @bot.user_id, "name" => "Spar agent", "bot" => true }, bot)
    assert response.parsed_body.find { |member| member["id"] == @member.id }["email"]

    log_in_as @colleague
    get "/api/v1/channels/dm_members", params: { include_bots: "true" }, as: :json
    assert_response :success
    assert_not_includes names(response.parsed_body), "Spar agent"

    # A guest: the bot of their channel, and still only the people they share one with
    log_in_as @guest
    get "/api/v1/channels/dm_members", params: { include_bots: "true" }, as: :json
    assert_response :success
    assert_includes names(response.parsed_body), "Spar agent"
    assert_not_includes names(response.parsed_body), "Carl Colleague"
  end

  test "a member opens a DM with the bot; the bot lists, reads and answers it" do
    log_in_as @member
    post "/api/v1/channels/create_dm", params: { member_ids: [ @bot.user_id ], message: { content: mention("Spar agent", "status?") } }, as: :json
    assert_response :success
    dm = Channel.find(response.parsed_body["channel_id"])
    assert dm.dm?
    assert_equal [ @member.id, @bot.user_id ].sort, dm.users.ids.sort
    question = dm.messages.sole
    assert_equal [ @bot.user_id ], question.mentions.pluck(:user_id)

    # The same DM again
    post "/api/v1/channels/create_dm", params: { member_ids: [ @bot.user_id ] }, as: :json
    assert_equal dm.id, response.parsed_body["channel_id"]

    get "/api/v1/channels", headers: bot_auth, as: :json
    assert_response :success
    listed = response.parsed_body["channels"].find { |c| c["id"] == dm.id }
    assert_equal "direct_message", listed["kind"]
    assert_equal "Mia Member", listed["name"]

    get "/api/v1/channels/#{dm.id}/messages", headers: bot_auth, as: :json
    assert_response :success
    assert_equal [ [ question.id, true ] ], response.parsed_body["messages"].map { |m| [ m["id"], m["mentions_bot"] ] }

    post "/api/v1/channels/#{dm.id}/messages", params: { message: { content: "All green" } }, headers: bot_auth, as: :json
    assert_response :success
    answer = Message.find(response.parsed_body["message"]["id"])
    assert_equal @bot.user, answer.user

    post "/api/v1/channels/#{dm.id}/messages/#{question.id}/replies", params: { message: { content: "Details" } }, headers: bot_auth, as: :json
    assert_response :success

    get "/api/v1/channels/#{dm.id}/messages", as: :json
    assert_response :success
    assert_includes response.parsed_body["messages"].map { |m| m["id"] }, answer.id
  end

  test "the user popover finds the DM with the bot" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    log_in_as @member

    get "/api/v1/channels/check_existing_dm", params: { member_ids: [ @member.id, @bot.user_id ] }, as: :json
    assert_response :success
    assert_equal dm.id, response.parsed_body["channel_id"]

    get "/api/v1/channels/#{dm.id}", as: :json
    assert_response :success
    assert_equal [ { "id" => @bot.user_id, "name" => "Spar agent", "bot" => true } ], response.parsed_body["channel"]["members"]
  end

  test "a guest DMs a bot of a channel they are in" do
    log_in_as @guest
    post "/api/v1/channels/create_dm", params: { member_ids: [ @bot.user_id ] }, as: :json
    assert_response :success
    assert_equal [ @guest.id, @bot.user_id ].sort, Channel.find(response.parsed_body["channel_id"]).users.ids.sort
  end

  test "nobody DMs a bot they share no channel with" do
    log_in_as @colleague
    assert_no_difference "Channel.count" do
      post "/api/v1/channels/create_dm", params: { member_ids: [ @bot.user_id ] }, as: :json
    end
    assert_response :forbidden
    assert_equal [ "You can only message bots you share a channel with" ], response.parsed_body["errors"]

    # Not in an archived channel either
    @bot.user.ensure_membership_in(@other_channel)
    @other_channel.update!(archived_at: Time.current)
    post "/api/v1/channels/create_dm", params: { member_ids: [ @bot.user_id ] }, as: :json
    assert_response :forbidden

    other_org_bot = Bot.build_for(organization: Organization.create!(name: "Other Bot Org"), created_by: @user, name: "Stranger")
    other_org_bot.save!
    @created_objects << other_org_bot.organization
    log_in_as @member
    post "/api/v1/channels/create_dm", params: { member_ids: [ other_org_bot.user_id ] }, as: :json
    assert_response :forbidden
  end

  test "a bot is never added to a DM between people" do
    log_in_as @user
    assert_no_difference "Channel.count" do
      post "/api/v1/channels/create_dm", params: { member_ids: [ @member.id, @bot.user_id ] }, as: :json
    end
    assert_response :unprocessable_entity
    assert_equal [ "A bot can only be in a direct message with one person" ], response.parsed_body["errors"]

    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    patch "/api/v1/channels/#{dm.id}", params: { member_ids: [ @bot.user_id ] }, as: :json
    assert_not dm.users.include?(@bot.user)
  end

  test "a bot can't open DMs itself" do
    post "/api/v1/channels/create_dm", params: { member_ids: [ @member.id ] }, headers: bot_auth, as: :json
    assert_response :forbidden
  end

  # --- Revoking -------------------------------------------------------------------

  test "revoking the bot takes it out of its DMs, which stay read-only for the person" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    question = dm.messages.create!(user: @member, content: "<div>Status?</div>")
    answer = dm.messages.create!(user: @bot.user, content: "<div>All green</div>")

    @bot.revoke!

    assert_not @bot.user.channel_memberships.exists?
    assert dm.reload.archived?
    assert_equal [ question.id, answer.id ], dm.messages.order(:id).ids

    log_in_as @member
    get "/api/v1/channels/#{dm.id}", as: :json
    assert_response :success
    assert response.parsed_body["channel"]["archived"]
    assert_equal [ "Spar agent" ], response.parsed_body["channel"]["members"].map { |m| m["name"] }

    get "/api/v1/channels/direct_messages", as: :json
    listed = response.parsed_body["channels"].find { |c| c["id"] == dm.id }
    assert_equal "Spar agent", listed["name"]

    get "/api/v1/channels/#{dm.id}/messages", as: :json
    assert_response :success
    assert_equal [ question.id, answer.id ], response.parsed_body["messages"].map { |m| m["id"] }

    assert_no_difference "Message.count" do
      post "/api/v1/channels/#{dm.id}/messages", params: { message: { content: "Hello?" } }, as: :json
      assert_response :forbidden
      assert_equal [ "This conversation is read-only." ], response.parsed_body["errors"]

      post "/api/v1/channels/#{dm.id}/messages/#{answer.id}/replies", params: { message: { content: "Hello?" } }, as: :json
      assert_response :forbidden
    end

    # A DM with just the person is not the old bot DM
    post "/api/v1/channels/create_dm", params: { member_ids: [ @member.id ] }, as: :json
    assert_response :success
    assert_not_equal dm.id, response.parsed_body["channel_id"]
  end
end
