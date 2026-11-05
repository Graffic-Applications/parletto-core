require "test_helper"

# PCORE-367: with a bot token, GET /api/v1/user_groups lists the bot's
# organization's user groups, as for any member, so an agent can @mention the
# right team. Creating, editing and deleting them stay owner-only, a 403 for
# a bot. The bot's @group mention notifies the group's members in the channel.
class BotUserGroupsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-groups-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot Groups Org")
    @member = create_user("bot-groups-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @guest = create_user("bot-groups-guest@example.com", "Gus Guest")
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")
    @outsider = create_user("bot-groups-outsider@example.com", "Otto Outsider")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")

    @channel = create_channel("bot-groups-room")
    [ @user, @member ].each { |user| user.ensure_membership_in(@channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Pager bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)

    @ops = UserGroup.create!(organization: @organization, handle: "ops", name: "Operations")
    @ops.member_ids = [ @member.id, @guest.id, @outsider.id ]
    @design = UserGroup.create!(organization: @organization, handle: "design", name: "Design")
    @design.member_ids = [ @user.id ]

    @other_organization = Organization.create!(name: "Other Bot Groups Org")
    @created_objects << @other_organization
    UserGroup.create!(organization: @other_organization, handle: "elsewhere", name: "Elsewhere")
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  test "a bot lists only its organization's user groups, without emails" do
    get "/api/v1/user_groups", headers: auth, as: :json

    assert_response :success
    body = response.parsed_body
    assert body["success"]
    assert_equal %w[design ops], body["user_groups"].map { |group| group["handle"] }
    ops = body["user_groups"].find { |group| group["handle"] == "ops" }
    # Every member, as a member who isn't a guest sees them
    assert_equal({ "id" => @ops.id, "handle" => "ops", "name" => "Operations",
                   "member_ids" => [ @member.id, @guest.id, @outsider.id ].sort, "member_count" => 3 }, ops)
    assert_no_match(/@example\.com|email/, response.body)
    assert response.headers["X-RateLimit-Limit"].present?
  end

  test "a bot can't create, edit or delete user groups" do
    assert_no_difference "UserGroup.count" do
      post "/api/v1/user_groups", params: { user_group: { handle: "bots", name: "Bots" } }, headers: auth, as: :json
    end
    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "Bots can't use this endpoint" ] }, response.parsed_body)

    patch "/api/v1/user_groups/#{@ops.id}", params: { user_group: { name: "Renamed" } }, headers: auth, as: :json
    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "Bots can't use this endpoint" ] }, response.parsed_body)
    assert_equal "Operations", @ops.reload.name

    assert_no_difference "UserGroup.count" do
      delete "/api/v1/user_groups/#{@ops.id}", headers: auth, as: :json
    end
    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "Bots can't use this endpoint" ] }, response.parsed_body)
  end

  test "a bot's @group mention notifies the group's members in the channel" do
    get "/api/v1/user_groups", headers: auth, as: :json
    handle = response.parsed_body["user_groups"].find { |group| group["name"] == "Operations" }["handle"]

    post "/api/v1/channels/#{@channel.id}/messages",
      params: { message: { content: "<div>@#{handle} the deploy failed</div>" } }, headers: auth, as: :json

    assert_response :success
    message = Message.find(response.parsed_body["message"]["id"])
    # Members outside the channel aren't mentioned, as for a person's message
    assert_equal [ @member.id ], message.mentions.pluck(:user_id)
  end
end
