require "test_helper"

# PCORE-255: GET /api/v1/people lists the active members of the current
# organization by name, for any member. Emails go to owners only.
class PeopleApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("people-api-owner@example.com", "Olive Owner")
    @organization = create_organization("People Api Org")
    @member = create_user("people-api-member@example.com", "Mia Member")
    @member.update!(title: "Product Designer", pronouns: "she/her", time_zone: "Europe/Berlin")
    @colleague = create_user("people-api-colleague@example.com", "carl Colleague")
    @colleague.update!(title: "Backend engineer")
    [ @member, @colleague ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end

    @outsider = create_user("people-api-outsider@example.com", "Otto Outsider")
    other_org = Organization.create!(name: "People Api Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: @outsider, organization: other_org, role: "owner")
  end

  def list(**params)
    get "/api/v1/people", params: params, as: :json
    assert_response :success
    response.parsed_body
  end

  test "a member gets everyone in the organization by name, without emails" do
    log_in_as @member
    body = list

    assert_equal [ "carl Colleague", "Mia Member", "Olive Owner" ], body["people"].map { |p| p["name"] }
    assert_equal false, body["has_more"]
    mia = body["people"].find { |p| p["id"] == @member.id }
    assert_equal "Product Designer", mia["title"]
    assert_equal "she/her", mia["pronouns"]
    assert_equal "Europe/Berlin", mia["time_zone"]
    body["people"].each { |person| assert_not person.key?("email"), person.inspect }
    assert_not_includes response.body, "@example.com"
  end

  test "another organization's members are excluded" do
    log_in_as @member
    ids = list["people"].map { |p| p["id"] }

    assert_not_includes ids, @outsider.id
  end

  test "owners also get emails" do
    log_in_as @user
    mia = list["people"].find { |p| p["id"] == @member.id }

    assert_equal "people-api-member@example.com", mia["email"]
  end

  test "q matches the name or the title, ignoring case" do
    log_in_as @member

    assert_equal [ @colleague.id ], list(q: "CARL")["people"].map { |p| p["id"] }
    assert_equal [ @member.id ], list(q: "designer")["people"].map { |p| p["id"] }
    assert_equal [], list(q: "100%")["people"]
  end

  test "deleted accounts are not listed" do
    @colleague.update_columns(deleted_at: Time.current)
    log_in_as @member

    assert_not_includes list["people"].map { |p| p["id"] }, @colleague.id
  end

  test "pages of fifty" do
    48.times do |i|
      user = create_user("people-api-extra-#{i}@example.com", format("Zed %02d", i))
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    log_in_as @member
    first = list
    second = list(page: 2)

    assert_equal 50, first["people"].size
    assert first["has_more"]
    assert_equal [ "Zed 47" ], second["people"].map { |p| p["name"] }
    assert_not second["has_more"]
  end

  # PCORE-349
  test "the organization's active bots are listed by name, with no email, title or time zone" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ledger bot")
    bot.save!
    revoked = Bot.build_for(organization: @organization, created_by: @user, name: "Old bot")
    revoked.save!
    revoked.revoke!
    other_org = Organization.find_by!(name: "People Api Other Org")
    Bot.build_for(organization: other_org, created_by: @outsider, name: "Foreign bot").save!

    log_in_as @user
    body = list

    assert_equal [ "carl Colleague", "Ledger bot", "Mia Member", "Olive Owner" ], body["people"].map { |p| p["name"] }
    entry = body["people"].find { |p| p["id"] == bot.user_id }
    assert_equal({ "id" => bot.user_id, "name" => "Ledger bot", "bot" => true, "can_message" => false, "photo_url" => nil }, entry)
    assert_not_includes response.body, "bots.parletto.invalid"
    assert_not_includes response.body, "Old bot"
    assert_not_includes response.body, "Foreign bot"
    body["people"].reject { |p| p["bot"] }.each { |person| assert_not person.key?("bot"), person.inspect }
  end

  test "a bot is messageable once it shares a channel with you, and search finds it by name" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ledger bot")
    bot.save!
    channel = create_channel("people-api-bots")
    [ @member, bot.user ].each { |user| user.ensure_membership_in(channel) }

    log_in_as @member
    assert_equal [ bot.user_id ], list(q: "LEDGER")["people"].map { |p| p["id"] }
    assert_equal true, list(q: "ledger")["people"].first["can_message"]

    log_in_as @colleague
    assert_equal false, list(q: "ledger")["people"].first["can_message"]
  end

  test "a guest sees only the bots they share a channel with" do
    shared_bot = Bot.build_for(organization: @organization, created_by: @user, name: "Shared bot")
    shared_bot.save!
    Bot.build_for(organization: @organization, created_by: @user, name: "Hidden bot").save!
    guest = create_user("people-api-guest@example.com", "Gus Guest")
    OrganizationMembership.create!(user: guest, organization: @organization, role: "guest")
    channel = create_channel("people-api-guest-bots")
    [ guest, @member, shared_bot.user ].each { |user| user.ensure_membership_in(channel) }

    log_in_as guest
    body = list

    assert_equal [ "Gus Guest", "Mia Member", "Shared bot" ], body["people"].map { |p| p["name"] }
    assert_equal true, body["people"].last["can_message"]
  end

  test "requires login" do
    get "/api/v1/people", as: :json

    assert_response :unauthorized
  end
end
