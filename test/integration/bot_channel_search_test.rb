require "test_helper"

# PCORE-379: a bot browses the public channels of its organization with the
# endpoint a member's channel browser uses, each marked is_member, so it finds
# a channel to join. Private channels, DMs between people, other
# organizations' and deleted channels stay hidden, as for a member, and
# unlike a member a bot sees no archived channels, which it couldn't join.
class BotChannelSearchTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-search-owner@example.com", "Olive Owner")
    @member = create_user("bot-search-member@example.com", "Mia Member")
    @organization = create_organization("Bot Search Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @joined = create_channel("deploys")
    @open = create_channel("project-x")
    @archived = create_channel("old-project")
    @archived.update!(archived_at: Time.current)
    @deleted = create_channel("gone-project")
    @deleted.update!(deleted_at: Time.current)
    @secret = Channel.create!(name: "secret-project", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << @secret
    [ @joined, @open, @archived, @secret ].each { |channel| ChannelMembership.create!(user: @user, channel: channel) }
    @people_dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    [ @user, @member ].each { |user| user.ensure_membership_in(@people_dm) }

    other_org = Organization.create!(name: "Other Search Org")
    @created_objects << other_org
    @theirs = Channel.create!(name: "their-project", organization: other_org, created_by: @member)
    @created_objects << @theirs

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Search bot")
    @bot.save!
    @bot.user.ensure_membership_in(@joined)
  end

  def auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  def search(params = {})
    get "/api/v1/channels/search", params: params, headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  def channel_ids(body)
    body["channels"].map { |c| c["id"] }
  end

  test "a bot lists its organization's public channels, each marked is_member" do
    channels = search["channels"].index_by { |c| c["id"] }

    assert_equal false, channels.fetch(@open.id)["is_member"]
    assert_equal true, channels.fetch(@joined.id)["is_member"]
    assert_equal "project-x", channels.fetch(@open.id)["name"]
    assert_equal "public_channel", channels.fetch(@open.id)["kind"]
    assert_equal false, channels.fetch(@open.id)["archived"]
    assert_equal 1, channels.fetch(@open.id)["member_count"]
  end

  test "private, archived, deleted and other organizations' channels and people's DMs aren't listed" do
    body = search
    ids = channel_ids(body)

    [ @secret, @archived, @deleted, @theirs, @people_dm ].each do |channel|
      assert_not_includes ids, channel.id, channel.name
    end
    assert_empty body["direct_messages"]
  end

  test "a private channel the bot is in isn't listed, as in a member's browser" do
    @bot.user.ensure_membership_in(@secret)

    assert_not_includes channel_ids(search), @secret.id
  end

  test "a query narrows the list by name" do
    ids = channel_ids(search(q: "project"))

    assert_includes ids, @open.id
    assert_not_includes ids, @joined.id
    [ @secret, @archived, @deleted, @theirs ].each { |channel| assert_not_includes ids, channel.id, channel.name }
  end

  test "a channel found there can be joined, and is then marked is_member" do
    post "/api/v1/channels/#{@open.id}/join", headers: auth, as: :json
    assert_response :success

    assert_equal true, search["channels"].find { |c| c["id"] == @open.id }["is_member"]
  end

  test "the bot's own DMs are listed by the person's name, as in the quick switcher" do
    dm = Channel.find_or_create_dm([ @member.id, @bot.user.id ], @organization)
    [ @member, @bot.user ].each { |user| user.ensure_membership_in(dm) }

    assert_equal [ { "id" => dm.id, "name" => "Mia Member", "score" => 50 } ], search["direct_messages"]
  end

  test "searching counts as a read" do
    search

    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "a member still sees archived public channels in the browser" do
    log_in_as @member
    get "/api/v1/channels/search", as: :json

    assert_response :success
    assert_includes channel_ids(response.parsed_body), @archived.id
  end
end
