require "test_helper"

# PCORE-389: with a bot token, /api/v1/notification_keywords lists, adds and
# removes the bot user's own keywords, with the JSON a person gets. A
# message with one of them, in a channel the bot is in, mentions the bot as
# it does a person (PCORE-253): in its mentions list, as mentions_bot, and
# not past a mute. Other organizations' messages never do.
class BotNotificationKeywordsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-keywords-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot Keywords Org")
    @member = create_user("bot-keywords-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("bot-keywords-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Keyword bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  def add_keyword(keyword, headers: auth)
    post "/api/v1/notification_keywords", params: { notification_keyword: { keyword: keyword } }, headers: headers, as: :json
  end

  def listed_keywords
    get "/api/v1/notification_keywords", headers: auth, as: :json
    assert_response :success
    response.parsed_body["notification_keywords"]
  end

  def bot_mentioned_message_ids
    get "/api/v1/mentions", headers: auth, as: :json
    assert_response :success
    response.parsed_body["mentions"].map { |mention| mention["message_id"] }
  end

  # Posted by @member through the API, as the web app does
  def post_as_member(text, channel: @channel)
    log_in_as @member
    post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: "<div>#{text}</div>" } }, as: :json
    assert_response :success
    Message.find(response.parsed_body["message"]["id"])
  end

  def bot_unread_count
    @bot.user.channel_memberships.find_by!(channel: @channel).reload.unread_count
  end

  test "a bot adds, lists and deletes its own keywords, with a person's JSON" do
    add_keyword("  Deploy ")
    assert_response :created
    deploy = response.parsed_body["notification_keyword"]
    assert_equal({ "id" => deploy["id"], "keyword" => "deploy" }, deploy)
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    add_keyword("incident")

    assert_equal %w[deploy incident], listed_keywords.map { |keyword| keyword["keyword"] }
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    delete "/api/v1/notification_keywords/#{deploy['id']}", headers: auth, as: :json
    assert_response :success
    assert_equal({ "success" => true }, response.parsed_body)
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal [ "incident" ], listed_keywords.map { |keyword| keyword["keyword"] }
    assert_equal [ "incident" ], @bot.user.notification_keywords.pluck(:keyword)
  end

  test "the list is the bot's own, apart from people's" do
    @user.notification_keywords.create!(keyword: "payroll")
    add_keyword("deploy")

    assert_equal [ "deploy" ], listed_keywords.map { |keyword| keyword["keyword"] }
    assert_equal [ "payroll" ], @user.notification_keywords.pluck(:keyword)
  end

  test "someone else's keyword is a 404 and stays" do
    keyword = @member.notification_keywords.create!(keyword: "payroll")

    delete "/api/v1/notification_keywords/#{keyword.id}", headers: auth, as: :json
    assert_response :not_found
    assert_equal false, response.parsed_body["success"]
    assert NotificationKeyword.exists?(keyword.id)
  end

  test "a duplicate, a blank or a 21st keyword is a 422 with the reason, as for a person" do
    add_keyword("deploy")
    add_keyword("DEPLOY")
    assert_response :unprocessable_entity
    assert_equal [ "Keyword has already been taken" ], response.parsed_body["errors"]

    add_keyword(" ")
    assert_response :unprocessable_entity

    19.times { |i| @bot.user.notification_keywords.create!(keyword: "word#{i}") }
    add_keyword("extra")
    assert_response :unprocessable_entity
    assert_equal [ "You can have up to 20 keywords" ], response.parsed_body["errors"]
  end

  test "a retried create with an Idempotency-Key is replayed, not a 422" do
    memory_store = ActiveSupport::Cache::MemoryStore.new
    Rails.stub(:cache, memory_store) do
      add_keyword("deploy", headers: auth.merge("Idempotency-Key" => "keyword-1"))
      assert_response :created
      first = response.parsed_body
      add_keyword("deploy", headers: auth.merge("Idempotency-Key" => "keyword-1"))
      assert_response :created
      assert_equal "true", response.headers["Idempotent-Replayed"]
      assert_equal first, response.parsed_body
    end
    assert_equal [ "deploy" ], @bot.user.notification_keywords.pluck(:keyword)
  end

  test "a keyword hit mentions the bot where it mentions a person: mentions list, mentions_bot and the event feed" do
    @bot.user.notification_keywords.create!(keyword: "deploy")
    @user.notification_keywords.create!(keyword: "deploy")
    message = post_as_member("Starting the Deploy now")
    other = post_as_member("Nothing to see, redeploy later")

    assert_equal [ @bot.user_id, @user.id ].sort, message.mentions.pluck(:user_id).sort
    assert_empty other.mentions
    assert_equal [ message.id ], bot_mentioned_message_ids

    get "/api/v1/channels/#{@channel.id}/messages/#{message.id}", headers: auth, as: :json
    assert_response :success
    assert_equal true, response.parsed_body["message"]["mentions_bot"]

    get "/api/v1/bot/events", params: { after_id: 0 }, headers: auth, as: :json
    assert_response :success
    flags = response.parsed_body["events"].to_h { |event| [ event["id"], event["mentions_bot"] ] }
    assert_equal({ message.id => true, other.id => false }, flags)
  end

  test "a keyword hit in a thread reply mentions the bot, as a person" do
    @bot.user.notification_keywords.create!(keyword: "deploy")
    @user.notification_keywords.create!(keyword: "deploy")
    root = post_as_member("Release notes")
    post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
      params: { message: { content: "<div>deploy is done</div>" } }, as: :json
    assert_response :success
    reply = Message.find(response.parsed_body["message"]["id"])

    assert_equal [ @bot.user_id, @user.id ].sort, reply.mentions.pluck(:user_id).sort
    assert_equal [ reply.id ], bot_mentioned_message_ids
  end

  test "a muted channel isn't lifted by a keyword, for a bot as for a person" do
    @bot.user.notification_keywords.create!(keyword: "deploy")
    @user.notification_keywords.create!(keyword: "deploy")
    [ @bot.user, @user ].each { |user| user.channel_memberships.find_by!(channel: @channel).update!(notification_level: "muted") }

    message = post_as_member("deploy is done")
    assert_empty message.mentions
    assert_empty bot_mentioned_message_ids
    assert_equal 0, bot_unread_count
  end

  test "a keyword hit raises the bot's badge once, as any message does" do
    @bot.user.notification_keywords.create!(keyword: "deploy")
    post_as_member("deploy is done")
    assert_equal 1, bot_unread_count
  end

  test "the bot's own message with its keyword doesn't mention it" do
    @bot.user.notification_keywords.create!(keyword: "deploy")
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "<div>deploy is done</div>" } },
      headers: auth, as: :json
    assert_response :success
    assert_empty Message.find(response.parsed_body["message"]["id"]).mentions
  end

  test "another organization's message with the bot's keyword is ignored, even with a membership there" do
    @bot.user.notification_keywords.create!(keyword: "deploy")
    other_owner = create_user("bot-keywords-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Keywords Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "keywords-elsewhere-room", organization: other_org, created_by: other_owner)
    @created_objects << foreign
    [ other_owner, @bot.user ].each { |user| ChannelMembership.create!(user: user, channel: foreign) }

    message = MessageCreationService.create(user: other_owner, channel: foreign, organization: other_org,
      params: { content: "<div>deploy is done</div>" })
    assert message.persisted?
    assert_empty message.mentions
    assert_empty bot_mentioned_message_ids
  end

  test "a revoked bot's token can't reach its keywords" do
    @bot.revoke!
    get "/api/v1/notification_keywords", headers: auth, as: :json
    assert_response :unauthorized
  end
end
