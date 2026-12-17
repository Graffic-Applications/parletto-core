require "test_helper"

# The composer's "/" list asks GET /api/v1/channels/:id/commands for the
# commands of the bots in the channel, and running one is
# POST /api/v1/channels/:id/commands/:name: no message, an invocation for the
# bot's feed. Members only.
class ChannelCommandsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("channel-commands-me@example.com", "Commands Me")
    @outsider = create_user("channel-commands-out@example.com", "Commands Outsider")
    @organization = create_organization("Channel Commands Org")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
    @channel = create_channel("channel-commands-room")
    @user.ensure_membership_in(@channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Deploybot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
    @bot.commands.create!(name: "deploy", args: "[env]", hint: "Deploy to an environment")
    @absent_bot = Bot.build_for(organization: @organization, created_by: @user, name: "Pagerbot")
    @absent_bot.save!
    @absent_bot.commands.create!(name: "page")
  end

  def list(channel: @channel)
    get "/api/v1/channels/#{channel.id}/commands", as: :json
  end

  def run_command(name, text, channel: @channel)
    post "/api/v1/channels/#{channel.id}/commands/#{name}", params: { text: text }, as: :json
  end

  test "a member sees the commands of the bots in the channel, not of bots elsewhere" do
    log_in_as @user
    list

    assert_response :success
    assert_equal [
      { "name" => "deploy", "args" => "[env]", "hint" => "Deploy to an environment", "bot" => { "id" => @bot.id, "name" => "Deploybot" } }
    ], response.parsed_body["commands"]
  end

  test "a revoked bot's commands are gone" do
    @bot.revoke!
    log_in_as @user
    list

    assert_equal [], response.parsed_body["commands"]
  end

  test "running a command records an invocation and posts nothing" do
    log_in_as @user
    assert_no_difference -> { Message.count } do
      run_command("deploy", " prod ")
    end

    assert_response :created
    invocation = CommandInvocation.sole
    assert_equal [ @bot, @user, @channel, "deploy", "prod" ],
      [ invocation.bot, invocation.user, invocation.channel, invocation.name, invocation.text ]
    assert_equal({ "id" => invocation.id, "name" => "deploy", "bot" => { "id" => @bot.id, "name" => "Deploybot" } },
      response.parsed_body["invocation"])
  end

  test "running a command enqueues one delivery per enabled webhook with /name as a trigger word" do
    webhooks = { "/deploy" => nil, "/page" => nil, "" => nil, "/DEPLOY, !ship" => Time.current }.map do |words, disabled_at|
      webhook = @organization.outgoing_webhooks.build(name: "Hook #{words}", url: "https://hooks.example.com/x",
        created_by: @user, channels: [ @channel ], trigger_word_list: words, disabled_at: disabled_at)
      webhook.generate_token
      webhook.save!
      webhook
    end
    log_in_as @user

    assert_enqueued_jobs 1, only: OutgoingWebhookJob do
      run_command("deploy", "prod")
    end
    assert_response :created
    assert_enqueued_with(job: OutgoingWebhookJob, args: [ webhooks.first, CommandInvocation.sole ])
  end

  test "a command of a bot not in the channel, or no command at all, is a 404" do
    log_in_as @user
    run_command("page", "")
    assert_response :not_found
    run_command("nope", "")
    assert_response :not_found
    assert_equal 0, CommandInvocation.count
  end

  test "non-members get a 404 for the list and for running a command" do
    log_in_as @outsider
    list
    assert_response :not_found
    run_command("deploy", "prod")
    assert_response :not_found
    assert_equal 0, CommandInvocation.count
  end

  test "an archived channel takes no commands" do
    @channel.update!(archived_at: Time.current)
    log_in_as @user
    run_command("deploy", "prod")

    assert_response :forbidden
    assert_equal [ Channel::ARCHIVED_ERROR ], response.parsed_body["errors"]
  end

  test "bots can't run commands" do
    post "/api/v1/channels/#{@channel.id}/commands/deploy", params: { text: "" },
      headers: { "Authorization" => "Bearer #{@bot.token}" }, as: :json
    assert_response :forbidden
  end
end
