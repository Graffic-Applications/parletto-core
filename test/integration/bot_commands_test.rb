require "test_helper"

# A bot registers slash commands with its token (PUT/GET/DELETE
# /api/v1/bot/commands), and the times members ran them come back once
# each as "command" events in GET /api/v1/bot/events with commands_after.
class BotCommandsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-commands-owner@example.com", "Commands Owner")
    @organization = create_organization("Bot Commands Org")
    @channel = create_channel("bot-commands-room")
    @user.ensure_membership_in(@channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Deploybot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
    @other_bot = Bot.build_for(organization: @organization, created_by: @user, name: "Pagerbot")
    @other_bot.save!

    @message = Message.create!(user: @user, channel: @channel, content: "<div>Hello</div>")
  end

  def auth(bot = @bot)
    { "Authorization" => "Bearer #{bot.token}" }
  end

  def put_commands(commands, bot: @bot)
    put "/api/v1/bot/commands", params: { commands: commands }, headers: auth(bot), as: :json
  end

  def listed_names(bot: @bot)
    get "/api/v1/bot/commands", headers: auth(bot), as: :json
    assert_response :success
    response.parsed_body["commands"].map { |command| command["name"] }
  end

  def get_events(params)
    get "/api/v1/bot/events", params: { after_id: @message.id }.merge(params), headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  def command_events(body)
    body["events"].select { |event| event["event"] == "command" }
  end

  def invoke(name, text = "", channel: @channel, bot: @bot)
    CommandInvocation.create!(bot: bot, user: @user, channel: channel, name: name, text: text)
  end

  def capture_broadcasts(&block)
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }, &block)
    broadcasts
  end

  test "a bot replaces, lists and deletes its commands, and members of its channels hear of each change" do
    broadcasts = capture_broadcasts do
      put_commands([ { name: "deploy", args: "[env]", hint: "Deploy to an environment" }, { name: "rollback" } ])
    end

    assert_response :success
    assert_equal "30", response.headers["X-RateLimit-Limit"]
    assert_equal [
      { "name" => "deploy", "args" => "[env]", "hint" => "Deploy to an environment" },
      { "name" => "rollback", "args" => nil, "hint" => nil }
    ], response.parsed_body["commands"]
    payloads = broadcasts.select { |b| b[:payload][:type] == "bot_commands_changed" }
    assert_includes payloads.map { |b| b[:user] }, @user
    assert_equal [ @channel.id ], payloads.map { |b| b[:payload][:channel_id] }.uniq

    assert_equal %w[deploy rollback], listed_names
    assert_equal "300", response.headers["X-RateLimit-Limit"]

    put_commands([ { name: "status-page", hint: "Open the status page" } ])
    assert_response :success
    assert_equal %w[status-page], listed_names

    delete "/api/v1/bot/commands/status-page", headers: auth, as: :json
    assert_response :success
    assert_equal [], listed_names

    delete "/api/v1/bot/commands/status-page", headers: auth, as: :json
    assert_response :not_found
  end

  test "names are validated, and a built-in or another bot's name is a 422 that says who owns it" do
    put_commands([ { name: "page" } ], bot: @other_bot)
    assert_response :success

    put_commands([ { name: "page" } ])
    assert_response :unprocessable_content
    assert_equal [ "page: /page is taken by Pagerbot" ], response.parsed_body["errors"]

    put_commands([ { name: "shrug" } ])
    assert_response :unprocessable_content
    assert_equal [ "shrug: /shrug is a built-in command" ], response.parsed_body["errors"]

    put_commands([ { name: "Deploy" }, { name: "a" * 33 }, { name: "" } ])
    assert_response :unprocessable_content
    assert_equal 3, response.parsed_body["errors"].size
    assert_match "lowercase letters, digits or dashes", response.parsed_body["errors"].first

    put_commands([ { name: "deploy" }, { name: "deploy" } ])
    assert_response :unprocessable_content
    assert_equal [ "/deploy is listed more than once" ], response.parsed_body["errors"]

    put "/api/v1/bot/commands", params: { commands: "deploy" }, headers: auth, as: :json
    assert_response :unprocessable_content

    # A refused list leaves the old one in place
    put_commands([ { name: "deploy" } ])
    put_commands([ { name: "deploy" }, { name: "page" } ])
    assert_response :unprocessable_content
    assert_equal %w[deploy], listed_names
  end

  test "a bot registers at most 25 commands" do
    put_commands((1..25).map { |i| { name: "cmd-#{i}" } })
    assert_response :success

    put_commands((1..26).map { |i| { name: "cmd-#{i}" } })
    assert_response :unprocessable_content
    assert_equal [ "A bot can register at most 25 commands" ], response.parsed_body["errors"]
    assert_equal 25, @bot.commands.count
  end

  test "the endpoints need a bot token: none is a 401, a member's session a 403" do
    get "/api/v1/bot/commands", as: :json
    assert_response :unauthorized
    put "/api/v1/bot/commands", params: { commands: [] }, as: :json
    assert_response :unauthorized
    delete "/api/v1/bot/commands/deploy", as: :json
    assert_response :unauthorized

    log_in_as @user
    get "/api/v1/bot/commands", as: :json
    assert_response :forbidden
  end

  test "revoking a bot frees its command names" do
    put_commands([ { name: "deploy" } ])
    @bot.revoke!

    put_commands([ { name: "deploy" } ], bot: @other_bot)
    assert_response :success
  end

  test "the feed round-trips commands_after and lists each invocation once, oldest first" do
    first = get_events({})
    assert_empty command_events(first)
    cursor = first["commands_cursor"]
    assert_match(/\A\d{4}-\d\d-\d\dT[\d:.]+Z_0\z/, cursor)

    deploy = invoke("deploy", "prod")
    invoke("page", "oncall", bot: @other_bot)
    rollback = invoke("rollback")

    body = get_events(commands_after: cursor)
    assert_equal [
      {
        "event" => "command", "id" => deploy.id, "name" => "deploy", "text" => "prod", "channel_id" => @channel.id,
        "user" => { "id" => @user.id, "name" => "Commands Owner" }, "invoked_at" => deploy.created_at.iso8601(6)
      },
      {
        "event" => "command", "id" => rollback.id, "name" => "rollback", "text" => "", "channel_id" => @channel.id,
        "user" => { "id" => @user.id, "name" => "Commands Owner" }, "invoked_at" => rollback.created_at.iso8601(6)
      }
    ], command_events(body)
    assert_equal false, body["has_more"]

    again = get_events(commands_after: body["commands_cursor"])
    assert_empty command_events(again)
  end

  test "limit sizes the commands list and has_more says more are waiting" do
    cursor = get_events({})["commands_cursor"]
    invocations = 3.times.map { |i| invoke("deploy", "run #{i}") }

    page = get_events(commands_after: cursor, limit: 2)
    assert_equal invocations.first(2).map(&:id), command_events(page).map { |e| e["id"] }
    assert page["has_more"]

    rest = get_events(commands_after: page["commands_cursor"], limit: 2)
    assert_equal [ invocations.last.id ], command_events(rest).map { |e| e["id"] }
    assert_not rest["has_more"]
  end

  test "invocations in a channel the bot has left drop out" do
    cursor = get_events({})["commands_cursor"]
    invoke("deploy")
    @bot.user.channel_memberships.destroy_all

    assert_empty command_events(get_events(commands_after: cursor))
  end

  test "a malformed commands_after is a 400" do
    get "/api/v1/bot/events", params: { after_id: @message.id, commands_after: "yesterday" }, headers: auth, as: :json
    assert_response :bad_request
    assert_equal [ "commands_after is invalid" ], response.parsed_body["errors"]
  end
end
