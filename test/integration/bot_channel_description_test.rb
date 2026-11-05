require "test_helper"

# PCORE-356: with a bot token, PATCH /api/v1/channels/:id sets the channel's
# description where any member may (can_be_edited_by?), and people hear about
# it. Anything else it sends (a name, member_ids, the posting restriction)
# is a 403, and a channel the bot isn't in is a 404.
class BotChannelDescriptionTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-topic-owner@example.com", "Olive Owner")
    @member = create_user("bot-topic-member@example.com", "Mia Member")
    @organization = create_organization("Bot Topic Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("topic-room")
    @channel.update!(description: "Kickoff")
    [ @user, @member ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Project bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  def edit(params, channel: @channel)
    patch "/api/v1/channels/#{channel.id}", params: params, headers: auth, as: :json
  end

  # The channel_updated broadcasts sent in the block
  def channel_updates
    deliveries = []
    recorder = ->(users:, payload:) { users.each { |user| deliveries << [ user, payload ] } if payload[:type] == "channel_updated" }
    NotificationBroadcaster.stub(:deliver_to_users, recorder) { yield }
    deliveries
  end

  ONLY_DESCRIPTION = { "success" => false, "errors" => [ "A bot can only change a channel's description" ] }.freeze
  NOT_FOUND = { "success" => false, "errors" => [ "Resource not found" ] }.freeze

  test "a bot sets the description, people see it and hear about it" do
    updates = channel_updates { edit({ channel: { description: "Status: PR #42 in review" } }) }

    assert_response :success
    assert_equal true, response.parsed_body["success"]
    assert_equal "Status: PR #42 in review", response.parsed_body.dig("channel", "description")
    assert_equal "Status: PR #42 in review", @channel.reload.description
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    assert_includes updates.map(&:first), @member
    payload = updates.find { |user, _| user == @member }.last
    assert_equal "Status: PR #42 in review", payload[:channel_description]
    assert_equal "topic-room", payload[:channel_name]

    log_in_as @member
    get "/api/v1/channels/#{@channel.id}", as: :json
    assert_equal "Status: PR #42 in review", response.parsed_body.dig("channel", "description")
  end

  test "a bot clears the description with a blank one, also sent unwrapped" do
    edit({ description: "" })

    assert_response :success
    assert_nil @channel.reload.description
  end

  test "a description over 250 characters is a 422" do
    edit({ channel: { description: "x" * 251 } })

    assert_response :unprocessable_entity
    assert_equal({ "success" => false, "errors" => [ "Description is too long (maximum is 250 characters)" ] }, response.parsed_body)
    assert_equal "Kickoff", @channel.reload.description
  end

  test "a name, member_ids or the posting restriction is a 403 and changes nothing" do
    [
      { channel: { name: "renamed" } },
      { channel: { description: "New", name: "renamed" } },
      { channel: { only_owners_can_post: true } },
      { channel: { description: "New", archived_at: Time.current.iso8601 } },
      { member_ids: [ @user.id ] },
      { channel: { description: "New" }, member_ids: [] }
    ].each do |params|
      assert_no_difference -> { @channel.channel_memberships.count } do
        edit(params)
      end

      assert_response :forbidden, params.inspect
      assert_equal ONLY_DESCRIPTION, response.parsed_body
    end

    @channel.reload
    assert_equal [ "topic-room", "Kickoff", false, nil ],
      [ @channel.name, @channel.description, @channel.only_owners_can_post, @channel.archived_at ]
  end

  test "where members can't edit the channel, the bot can't either" do
    secret = Channel.create!(name: "topic-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << secret
    ChannelMembership.create!(user: @user, channel: secret)
    @bot.user.ensure_membership_in(secret)
    dm = Channel.find_or_create_dm([ @member.id, @bot.user_id ], @organization)
    [ @member, @bot.user ].each { |user| user.ensure_membership_in(dm) }

    [ secret, dm ].each do |channel|
      edit({ channel: { description: "Mine now" } }, channel: channel)

      assert_response :forbidden
      assert_equal({ "success" => false, "errors" => [ "Permission denied" ] }, response.parsed_body)
      assert_nil channel.reload.description
    end
  end

  test "a channel the bot isn't in, an archived one and another organization's are a 404" do
    lobby = create_channel("topic-lobby")
    ChannelMembership.create!(user: @user, channel: lobby)
    archived = create_channel("topic-archived")
    @bot.user.ensure_membership_in(archived)
    archived.update!(archived_at: Time.current)

    owner = create_user("bot-topic-foreign@example.com", "Foreign Owner")
    other_org = Organization.create!(name: "Bot Topic Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "topic-foreign", organization: other_org, created_by: owner)
    foreign.channel_memberships.create!(user: owner)
    @bot.user.ensure_membership_in(foreign)

    [ lobby, archived, foreign ].each do |channel|
      edit({ channel: { description: "Hello" } }, channel: channel)

      assert_response :not_found
      assert_equal NOT_FOUND, response.parsed_body
      assert_nil channel.reload.description
    end
  end

  test "reading the channel tells the bot whether it may set the description" do
    secret = Channel.create!(name: "topic-secret", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << secret
    ChannelMembership.create!(user: @user, channel: secret)
    @bot.user.ensure_membership_in(secret)

    get "/api/v1/channels/#{@channel.id}", headers: auth, as: :json
    assert_equal true, response.parsed_body.dig("channel", "can_edit_description")

    get "/api/v1/channels/#{secret.id}", headers: auth, as: :json
    assert_equal false, response.parsed_body.dig("channel", "can_edit_description")
  end
end
