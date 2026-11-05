require "test_helper"

# PCORE-350: an organization's active bots can be user group members. An
# @group mention reaches each bot member as an @mention of that bot does
# (PCORE-333): it is added to the channel only if the sender may add members,
# and it sees the mention in its event feed. Revoked bots drop out.
class UserGroupBotsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("group-bots-owner@example.com", "Olive Owner")
    @organization = create_organization("Group Bots Org")
    @member = create_user("group-bots-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")

    @channel = create_channel("lobby")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }
    @private = Channel.create!(name: "finance", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << @private
    [ @user, @member ].each { |user| user.ensure_membership_in(@private) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ledger bot")
    @bot.save!
    @group = UserGroup.create!(organization: @organization, handle: "ops", name: "Operations")
    @group.member_ids = [ @user.id, @bot.user_id ]
  end

  def post_group_mention(channel)
    post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: "<div>@ops please look</div>" } }, as: :json
    assert_response :success
    Message.find(response.parsed_body["message"]["id"])
  end

  def bot_event(message)
    get "/api/v1/bot/events", params: { after_id: message.id - 1 }, headers: { "Authorization" => "Bearer #{@bot.token}" }, as: :json
    assert_response :success
    response.parsed_body["events"].find { |event| event["id"] == message.id }
  end

  def member?(channel, user)
    channel.channel_memberships.exists?(user: user)
  end

  test "an owner saves a group with a bot member and gets it back" do
    log_in_as @user

    patch "/api/v1/user_groups/#{@group.id}", params: { user_group: { member_ids: [ @member.id, @bot.user_id ] } }, as: :json

    assert_response :success
    assert_equal [ @member.id, @bot.user_id ].sort, response.parsed_body["user_group"]["member_ids"]
  end

  test "a group mention reaches a bot member already in the channel through its event feed" do
    @bot.user.ensure_membership_in(@channel)
    log_in_as @member

    message = post_group_mention(@channel)

    assert_equal [ @user.id, @bot.user_id ].sort, message.mentions.pluck(:user_id).sort
    # Like an @mention of the bot, it follows no thread
    assert_not ThreadParticipation.exists?(user: @bot.user)
    event = bot_event(message)
    assert event
    assert event["mentions_bot"]
  end

  test "a group mention adds a bot member outside a public channel, as an @mention of it would" do
    log_in_as @member

    message = post_group_mention(@channel)

    assert member?(@channel, @bot.user)
    assert_includes message.mentions.pluck(:user_id), @bot.user_id
    assert bot_event(message)["mentions_bot"]
  end

  test "a member who may not add to a private channel doesn't pull the bot in" do
    log_in_as @member

    message = post_group_mention(@private)

    assert_not member?(@private, @bot.user)
    assert_equal [ @user.id ], message.mentions.pluck(:user_id)
  end

  test "a revoked bot drops out of the group's mentions" do
    @bot.user.ensure_membership_in(@channel)
    @bot.revoke!
    log_in_as @member

    message = post_group_mention(@channel)

    assert_not member?(@channel, @bot.user)
    assert_equal [ @user.id ], message.mentions.pluck(:user_id)
  end
end
