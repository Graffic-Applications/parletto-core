require "test_helper"

# PCORE-363: with a bot token, GET /api/v1/people lists the bot's
# organization's people, as for a member who isn't an owner, so an agent
# turns a user id into a name. No emails; guests and deactivated users as
# for a member; bots keep their bot flag, and a bot can DM nobody.
class BotPeopleTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-people-owner@example.com", "Olive Owner")
    @organization = create_organization("Bot People Org")
    @member = create_user("bot-people-member@example.com", "Mia Member")
    @member.update!(title: "Product Designer", pronouns: "she/her", time_zone: "Europe/Berlin")
    @colleague = create_user("bot-people-colleague@example.com", "carl Colleague")
    @colleague.update!(title: "Backend engineer")
    [ @member, @colleague ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @guest = create_user("bot-people-guest@example.com", "Gus Guest")
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")
    @gone = create_user("bot-people-gone@example.com", "Dee Deactivated")
    OrganizationMembership.create!(user: @gone, organization: @organization, role: "member")
    @gone.update_columns(deleted_at: Time.current)

    @channel = create_channel("bot-people-room")
    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ship bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
    @other_bot = Bot.build_for(organization: @organization, created_by: @user, name: "Deploy bot")
    @other_bot.save!
    @other_bot.user.ensure_membership_in(@channel)

    @other_organization = Organization.create!(name: "Other Bot People Org")
    @created_objects << @other_organization
    @outsider = create_user("bot-people-outsider@example.com", "Otto Outsider")
    OrganizationMembership.create!(user: @outsider, organization: @other_organization, role: "owner")
    @other_org_bot = Bot.build_for(organization: @other_organization, created_by: @outsider, name: "Elsewhere bot")
    @other_org_bot.save!
  end

  def list(token = @token, **params)
    get "/api/v1/people", params: params, headers: { "Authorization" => "Bearer #{token}" }, as: :json
    assert_response :success
    response.parsed_body
  end

  test "a bot lists its organization's people as a member does, without emails" do
    body = list

    assert_equal [ "carl Colleague", "Deploy bot", "Gus Guest", "Mia Member", "Olive Owner", "Ship bot" ],
      body["people"].map { |person| person["name"] }
    assert_equal 1, body["page"]
    assert_equal false, body["has_more"]
    mia = body["people"].find { |person| person["id"] == @member.id }
    assert_equal "Product Designer", mia["title"]
    assert_equal "she/her", mia["pronouns"]
    assert_equal "Europe/Berlin", mia["time_zone"]
    assert_equal false, mia["guest"]
    assert body["people"].find { |person| person["id"] == @guest.id }["guest"]
    body["people"].each { |person| assert_not person.key?("email"), person.inspect }
    assert_not_includes response.body, "@example.com"
    assert response.headers["X-RateLimit-Limit"].present?
  end

  test "bots keep their bot flag, and a bot can message none of them" do
    people = list["people"]

    [ @bot, @other_bot ].each do |bot|
      json = people.find { |person| person["id"] == bot.user_id }
      assert_equal true, json["bot"], json.inspect
      assert_equal false, json["can_message"], json.inspect
    end
  end

  test "q searches the name or the title, and pages work" do
    assert_equal [ "Mia Member" ], list(q: "DESIGNER")["people"].map { |person| person["name"] }
    assert_equal [ "carl Colleague" ], list(q: "carl")["people"].map { |person| person["name"] }
    assert_equal [ "Deploy bot" ], list(q: "deploy")["people"].map { |person| person["name"] }

    second = list(page: 2)
    assert_equal 2, second["page"]
    assert_equal [], second["people"]
  end

  test "a bot from another organization sees none of this organization's people" do
    people = list(@other_org_bot.token)["people"]

    assert_equal [ "Elsewhere bot", "Otto Outsider" ], people.map { |person| person["name"] }
    assert_not_includes response.body, "@example.com"
  end
end
