require "test_helper"

# A bot creates a channel with the endpoint people use (PCORE-840): public
# or private, with member_ids, the bot as its creator and a member. The
# people added get a join line and the new_channel broadcast; bots get
# neither. It counts as a write, is audited as channel_created with the bot
# as the actor, and a name already taken is a 422. Guests still can't
# create channels, and a DM stays out of a bot's reach.
class BotChannelCreateTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("bot-create-owner@example.com", "Olive Owner")
    @member = create_user("bot-create-member@example.com", "Mia Member")
    @organization = create_organization("Bot Create Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Project bot")
    @bot.save!
    @other_bot = Bot.build_for(organization: @organization, created_by: @user, name: "Deploy bot")
    @other_bot.save!
  end

  def auth
    { "Authorization" => "Bearer #{@bot.token}" }
  end

  def create(channel, member_ids: nil, headers: {})
    params = { channel: channel }
    params[:member_ids] = member_ids if member_ids
    post "/api/v1/channels", params: params, headers: auth.merge(headers), as: :json
  end

  def created_channel
    Channel.find(response.parsed_body.dig("channel", "id"))
  end

  def with_stores(&block)
    memory_store = ActiveSupport::Cache::MemoryStore.new
    store = Api::V1::BaseController.cache_store
    store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      store.stub(:read, ->(*args, **kwargs) { memory_store.read(*args, **kwargs) }) do
        store.stub(:write, ->(*args, **kwargs) { memory_store.write(*args, **kwargs) }) do
          Rails.stub(:cache, ActiveSupport::Cache::MemoryStore.new, &block)
        end
      end
    end
  end

  test "a bot creates a public channel with members, as a person does" do
    create({ name: "spar-pcore", description: "Project PCORE" }, member_ids: [ @user.id, @member.id, @other_bot.user.id ])

    assert_response :success
    body = response.parsed_body
    assert_equal true, body["success"]
    channel = created_channel
    assert_equal "/channels/#{channel.id}", body["redirect_url"]
    assert_equal "spar-pcore", body.dig("channel", "name")
    assert channel.public_channel?
    assert_equal "Project PCORE", channel.description
    assert_equal @bot.user, channel.created_by
    assert_equal @organization, channel.organization
    assert_equal [ @bot.user, @user, @member, @other_bot.user ].map(&:id).sort, channel.users.pluck(:id).sort

    # Join lines for the people, none for the bots
    joins = channel.messages.where(kind: Message::SYSTEM_JOIN_KIND)
    assert_equal [ @user.id, @member.id ].sort, joins.pluck(:user_id).sort

    # It shows up in the bot's own list
    get "/api/v1/channels", headers: auth, as: :json
    assert_includes response.parsed_body["channels"].map { |c| c["id"] }, channel.id
  end

  test "a bot creates a private channel with private \"1\" or true" do
    create({ name: "spar-secret", private: "1" }, member_ids: [ @member.id ])

    assert_response :success
    channel = created_channel
    assert channel.private_channel?
    assert_equal @bot.user, channel.created_by
    assert_equal [ @bot.user.id, @member.id ].sort, channel.users.pluck(:id).sort

    create({ name: "spar-secret-2", private: true })

    assert_response :success
    assert created_channel.private_channel?
    assert_equal [ @bot.user.id ], created_channel.users.pluck(:id)
  end

  test "the people added get the channel live; bots get no new_channel broadcast" do
    create({ name: "spar-live" }, member_ids: [ @member.id, @other_bot.user.id ])

    assert_response :success
    channel = created_channel
    live = broadcasts(NotificationsChannel.broadcasting_for(@member)).map { |b| JSON.parse(b) }
    new_channel = live.find { |payload| payload["type"] == "new_channel" }
    assert new_channel, "no new_channel broadcast for the member: #{live.inspect}"
    assert_equal channel.id, new_channel["channel_id"]
    assert_equal "spar-live", new_channel["channel_name"]

    [ @bot.user, @other_bot.user ].each do |bot_user|
      assert_empty broadcasts(NotificationsChannel.broadcasting_for(bot_user)).map { |b| JSON.parse(b) }
        .select { |payload| payload["type"] == "new_channel" }
    end
  end

  test "channel_created is audited with the bot as its actor, and members added are logged" do
    assert_difference -> { AuditEvent.where(action: "channel_created").count }, 1 do
      create({ name: "spar-audit", private: "1" }, member_ids: [ @member.id ])
    end

    assert_response :success
    channel = created_channel
    event = AuditEvent.find_by!(action: "channel_created", target: channel)
    assert_equal @bot.user, event.actor
    assert_equal @organization, event.organization
    assert_equal({ "name" => "spar-audit", "private" => true }, event.metadata)
    added = AuditEvent.find_by!(action: "channel_member_added", target: channel)
    assert_equal @bot.user, added.actor
  end

  test "it counts against the bot's write limit" do
    with_stores do
      create({ name: "spar-limit-1" })
      assert_response :success
      assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
      assert_equal (Api::V1::BaseController::BOT_WRITE_LIMIT - 1).to_s, response.headers["X-RateLimit-Remaining"]

      create({ name: "spar-limit-2" })
      assert_equal (Api::V1::BaseController::BOT_WRITE_LIMIT - 2).to_s, response.headers["X-RateLimit-Remaining"]
    end
  end

  test "a name already taken is a 422 in the bot error shape" do
    create_channel("spar-taken")

    assert_no_difference -> { Channel.count } do
      create({ name: "Spar-Taken" }, member_ids: [ @member.id ])
    end

    assert_response :unprocessable_content
    assert_equal false, response.parsed_body["success"]
    assert_equal [ "Name is already used by another channel in this organization" ], response.parsed_body["errors"]
  end

  test "people outside the organization and revoked bots in member_ids are skipped" do
    outsider = create_user("bot-create-outsider@example.com", "Otto Outsider")
    @other_bot.revoke!

    create({ name: "spar-skip" }, member_ids: [ outsider.id, @other_bot.user.id, @member.id ])

    assert_response :success
    assert_equal [ @bot.user.id, @member.id ].sort, created_channel.users.pluck(:id).sort
  end

  test "a bot still can't create a DM" do
    post "/api/v1/channels/create_dm", params: { user_ids: [ @member.id ] }, headers: auth, as: :json

    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "Bots can't use this endpoint" ] }, response.parsed_body)
  end

  test "a guest still can't create a channel" do
    guest = create_user("bot-create-guest@example.com", "Gus Guest")
    OrganizationMembership.create!(user: guest, organization: @organization, role: "guest")
    log_in_as guest

    assert_no_difference -> { Channel.count } do
      post "/api/v1/channels", params: { channel: { name: "guest-room" } }, as: :json
    end

    assert_response :forbidden
  end
end
