require "test_helper"

# Add people, when creating a channel and from a channel's menu,
# adds the organization's active bots like people: the same endpoints and the
# same rule, private channels included. The bot settings page
# reads the same memberships, so it lists the channel too.
class ChannelAddBotsTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("add-bots-owner@example.com", "Olive Owner")
    @organization = create_organization("Add Bots Org")
    @member = create_user("add-bots-member@example.com", "Mia Member")
    @creator = create_user("add-bots-creator@example.com", "Cleo Creator")
    [ @member, @creator ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end

    @public = create_channel("lobby")
    [ @user, @member ].each { |user| user.ensure_membership_in(@public) }
    @private = Channel.create!(name: "finance", organization: @organization, created_by: @creator, kind: :private_channel)
    @created_objects << @private
    [ @creator, @member ].each { |user| user.ensure_membership_in(@private) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ledger bot")
    @bot.save!
  end

  def add(channel, *users)
    patch "/api/v1/channels/#{channel.id}", params: { member_ids: users.map(&:id) }, as: :json
  end

  def member?(channel, user)
    channel.channel_memberships.exists?(user: user)
  end

  def members_json(channel, addable: false)
    get "/api/v1/channels/#{channel.id}/members", params: (addable ? { include_addable: "true" } : {}), as: :json
    assert_response :success
    response.parsed_body
  end

  test "the picker's addable members list the active bot, with no email" do
    log_in_as @member
    entry = members_json(@public, addable: true).find { |member| member["id"] == @bot.user_id }

    assert_equal({ "id" => @bot.user_id, "name" => "Ledger bot", "display_name" => nil, "bot" => true, "photo_url" => nil, "guest" => false, "addable" => true }, entry)
  end

  test "creating a channel with a bot among the members adds it" do
    log_in_as @member
    post "/api/v1/channels", params: { channel: { name: "launch", private: "1" }, member_ids: [ @creator.id, @bot.user_id ] }, as: :json
    assert_response :success
    channel = Channel.find(response.parsed_body["channel"]["id"])
    @created_objects << channel

    assert member?(channel, @creator)
    assert member?(channel, @bot.user)
    # Logged like a person added to a private channel
    assert AuditEvent.where(action: "channel_member_added", target: channel)
      .any? { |event| event.metadata["user_id"] == @bot.user_id }
  end

  test "any member adds a bot to a public channel, and the members list shows it" do
    log_in_as @member
    add(@public, @bot.user)
    assert_response :success
    assert member?(@public, @bot.user)

    entry = members_json(@public).find { |member| member["id"] == @bot.user_id }
    assert_equal true, entry["bot"]
    assert_nil members_json(@public, addable: true).find { |member| member["id"] == @bot.user_id && member["addable"] }
  end

  test "a bot hears of being added from its event feed, not a new_channel broadcast" do
    log_in_as @member
    add(@public, @bot.user)

    assert_empty broadcasts(NotificationsChannel.broadcasting_for(@bot.user))
  end

  test "only the creator or an owner adds a bot to a private channel" do
    log_in_as @member
    assert_nil members_json(@private, addable: true).find { |member| member["id"] == @bot.user_id }
    add(@private, @bot.user)
    assert_response :forbidden
    assert_not member?(@private, @bot.user)

    log_in_as @creator
    add(@private, @bot.user)
    assert_response :success
    assert member?(@private, @bot.user)
  end

  test "a revoked bot, or another organization's, is not added" do
    @bot.revoke!
    other = Organization.create!(name: "Elsewhere Org")
    @created_objects << other
    other_bot = Bot.build_for(organization: other, created_by: @user, name: "Stranger bot")
    other_bot.save!

    log_in_as @member
    assert_nil members_json(@public, addable: true).find { |member| member["bot"] }
    add(@public, @bot.user, other_bot.user)
    assert_response :success
    assert_not member?(@public, @bot.user)
    assert_not member?(@public, other_bot.user)
  end

  test "the bot settings page lists a channel the bot was added to from Add people, and its removal" do
    log_in_as @member
    add(@public, @bot.user)

    log_in_as @user
    get "/api/v1/bots", as: :json
    assert_equal [ "lobby" ], response.parsed_body["bots"].first["channels"].map { |channel| channel["name"] }

    delete "/api/v1/bots/#{@bot.id}/channels/#{@public.id}", as: :json
    assert_response :success
    assert_nil members_json(@public).find { |member| member["id"] == @bot.user_id }
  end
end
