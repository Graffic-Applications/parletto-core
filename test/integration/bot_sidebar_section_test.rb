require "test_helper"

# PCORE-385: with a bot token, GET and POST /api/v1/sidebar_sections list and
# create the bot's own sidebar sections, and PATCH
# /api/v1/channels/:id/sidebar_section files a channel or DM the bot is in
# under one of them, or back with a null sidebar_section_id, as for a member.
# The bot reads it back as "sidebar_section_id" on GET /api/v1/channels.
# PCORE-390: PATCH and DELETE /api/v1/sidebar_sections/:id rename, move,
# collapse and delete the bot's own sections, as for a member.
class BotSidebarSectionTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-section-owner@example.com", "Section Owner")
    @organization = create_organization("Bot Sidebar Section Org")
    @channel = create_channel("bot-section-room")
    @user.ensure_membership_in(@channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Section bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def create_section(name)
    post "/api/v1/sidebar_sections", params: { sidebar_section: { name: name } }, headers: auth, as: :json
    assert_response :created
    response.parsed_body.dig("sidebar_section", "id")
  end

  def file(section_id, channel = @channel)
    patch "/api/v1/channels/#{channel.id}/sidebar_section", params: { sidebar_section_id: section_id }, headers: auth, as: :json
  end

  def bot_membership(channel = @channel)
    @bot.user.channel_memberships.find_by!(channel: channel)
  end

  def listed_section_id(channel = @channel)
    get "/api/v1/channels", headers: auth, as: :json
    assert_response :success
    response.parsed_body["channels"].find { |listed| listed["id"] == channel.id }["sidebar_section_id"]
  end

  test "a bot creates and lists its own sections, apart from people's" do
    @user.sidebar_sections.create!(organization: @organization, name: "People's")

    post "/api/v1/sidebar_sections", params: { sidebar_section: { name: " Watching " } }, headers: auth, as: :json
    assert_response :created
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    section = response.parsed_body["sidebar_section"]
    assert_equal({ "name" => "Watching", "position" => 0, "collapsed" => false }, section.except("id"))
    assert_equal @bot.user, SidebarSection.find(section["id"]).user

    create_section("Later")
    get "/api/v1/sidebar_sections", headers: auth, as: :json
    assert_response :success
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal %w[Watching Later], response.parsed_body["sidebar_sections"].map { |listed| listed["name"] }
  end

  test "a blank name is a 422" do
    post "/api/v1/sidebar_sections", params: { sidebar_section: { name: " " } }, headers: auth, as: :json
    assert_response :unprocessable_content
    assert_empty @bot.user.sidebar_sections
  end

  test "a bot files a channel under its section and back, and reads it on its channel list" do
    section_id = create_section("Watching")
    assert_nil listed_section_id

    file(section_id)
    assert_response :success
    assert_equal({ "success" => true, "sidebar_section_id" => section_id, "starred" => false }, response.parsed_body)
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal section_id, bot_membership.sidebar_section_id
    assert_equal section_id, listed_section_id
    get "/api/v1/channels/#{@channel.id}", headers: auth, as: :json
    assert_equal section_id, response.parsed_body.dig("channel", "sidebar_section_id")
    assert_nil @user.channel_memberships.find_by!(channel: @channel).sidebar_section_id

    file(nil)
    assert_response :success
    assert_equal({ "success" => true, "sidebar_section_id" => nil, "starred" => false }, response.parsed_body)
    assert_nil bot_membership.reload.sidebar_section_id
    assert_nil listed_section_id
  end

  test "filing a starred channel unstars it, and starring it takes it out of the section, as for people" do
    section_id = create_section("Watching")
    patch "/api/v1/channels/#{@channel.id}/star", params: { starred: true }, headers: auth, as: :json

    file(section_id)
    assert_equal({ "success" => true, "sidebar_section_id" => section_id, "starred" => false }, response.parsed_body)

    patch "/api/v1/channels/#{@channel.id}/star", params: { starred: true }, headers: auth, as: :json
    assert_equal({ "success" => true, "starred" => true, "sidebar_section_id" => nil }, response.parsed_body)
  end

  test "a bot files a DM it is in" do
    dm = Channel.find_or_create_dm([ @user.id, @bot.user_id ], @organization)
    section_id = create_section("People")

    file(section_id, dm)
    assert_response :success
    assert_equal section_id, bot_membership(dm).sidebar_section_id
    assert_equal section_id, listed_section_id(dm)
  end

  test "someone else's section is a 404" do
    theirs = @user.sidebar_sections.create!(organization: @organization, name: "Mine")

    file(theirs.id)
    assert_response :not_found
    assert_nil bot_membership.reload.sidebar_section_id
  end

  test "a channel the bot isn't in, a missing, an archived or a deleted one is a 404" do
    section_id = create_section("Watching")
    outside = create_channel("bot-section-outside")
    @user.ensure_membership_in(outside)
    archived = create_channel("bot-section-archived")
    @bot.user.ensure_membership_in(archived)
    archived.update!(archived_at: Time.current)
    deleted = create_channel("bot-section-deleted")
    @bot.user.ensure_membership_in(deleted)
    deleted.update!(deleted_at: Time.current)

    [ outside, archived, deleted ].each do |channel|
      file(section_id, channel)
      assert_response :not_found
      assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
    end
    assert_nil bot_membership(archived).reload.sidebar_section_id
    assert_nil bot_membership(deleted).reload.sidebar_section_id

    patch "/api/v1/channels/0/sidebar_section", params: { sidebar_section_id: section_id }, headers: auth, as: :json
    assert_response :not_found
  end

  test "another organization's channel is a 404, even with a membership there" do
    section_id = create_section("Watching")
    other_owner = create_user("bot-section-elsewhere@example.com", "Elsa Elsewhere")
    other_org = Organization.create!(name: "Bot Sidebar Section Elsewhere")
    @created_objects << other_org
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    foreign = Channel.create!(name: "section-elsewhere-room", organization: other_org, created_by: other_owner)
    @bot.user.ensure_membership_in(foreign)

    file(section_id, foreign)
    assert_response :not_found
    assert_nil bot_membership(foreign).reload.sidebar_section_id
  end

  test "a bot can't have a section in another organization" do
    other_org = Organization.create!(name: "Bot Sidebar Section Other")
    @created_objects << other_org

    section = SidebarSection.new(user: @bot.user, organization: other_org, name: "Elsewhere")
    assert_not section.valid?
    assert_includes section.errors[:organization], "is not one of yours"
  end

  def update_section(section_id, attributes)
    patch "/api/v1/sidebar_sections/#{section_id}", params: { sidebar_section: attributes }, headers: auth, as: :json
  end

  def listed_sections
    get "/api/v1/sidebar_sections", headers: auth, as: :json
    response.parsed_body["sidebar_sections"].map { |listed| [ listed["name"], listed["position"] ] }
  end

  test "a bot renames and collapses its section" do
    section_id = create_section("Watching")

    update_section(section_id, { name: " Agent ", collapsed: true })
    assert_response :success
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_equal({ "sidebar_section" => { "id" => section_id, "name" => "Agent", "position" => 0, "collapsed" => true } },
      response.parsed_body)

    update_section(section_id, { collapsed: false })
    assert_equal({ "id" => section_id, "name" => "Agent", "position" => 0, "collapsed" => false }, response.parsed_body["sidebar_section"])
    assert_equal [ [ "Agent", 0 ] ], listed_sections
  end

  test "a bot moves its section, and the others make room" do
    first = create_section("First")
    create_section("Second")
    create_section("Third")

    update_section(first, { position: 2 })
    assert_response :success
    assert_equal 2, response.parsed_body.dig("sidebar_section", "position")
    assert_equal [ [ "Second", 0 ], [ "Third", 1 ], [ "First", 2 ] ], listed_sections

    update_section(first, { position: -5 })
    assert_equal 0, response.parsed_body.dig("sidebar_section", "position")
    assert_equal [ [ "First", 0 ], [ "Second", 1 ], [ "Third", 2 ] ], listed_sections
  end

  test "a blank or too long name is a 422, and the section keeps its name" do
    section_id = create_section("Watching")

    update_section(section_id, { name: " " })
    assert_response :unprocessable_content
    assert_equal({ "success" => false, "errors" => [ "Name can't be blank" ] }, response.parsed_body)
    update_section(section_id, { name: "x" * 41 })
    assert_response :unprocessable_content
    assert_equal [ "Name is too long (maximum is 40 characters)" ], response.parsed_body["errors"]
    assert_equal "Watching", SidebarSection.find(section_id).name
  end

  test "a bot deletes its section and its channels go back" do
    section_id = create_section("Watching")
    file(section_id)

    delete "/api/v1/sidebar_sections/#{section_id}", headers: auth, as: :json
    assert_response :success
    assert_equal({ "success" => true }, response.parsed_body)
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    assert_not SidebarSection.exists?(section_id)
    assert_nil bot_membership.reload.sidebar_section_id
    assert_nil listed_section_id
    assert_empty listed_sections

    delete "/api/v1/sidebar_sections/#{section_id}", headers: auth, as: :json
    assert_response :not_found
  end

  test "someone else's or another organization's section is a 404 to rename, move or delete" do
    theirs = @user.sidebar_sections.create!(organization: @organization, name: "Mine")
    other_org = Organization.create!(name: "Bot Sidebar Section Away")
    @created_objects << other_org
    away = SidebarSection.new(user: @bot.user, organization: other_org, name: "Away")
    away.save!(validate: false)

    [ theirs, away ].each do |section|
      update_section(section.id, { name: "Renamed", collapsed: true, position: 3 })
      assert_response :not_found
      assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
      delete "/api/v1/sidebar_sections/#{section.id}", headers: auth, as: :json
      assert_response :not_found
      section.reload
      assert_equal [ false, 0 ], [ section.collapsed, section.position ]
    end
    assert_equal "Mine", theirs.name
    assert_equal "Away", away.name
    update_section(0, { name: "Renamed" })
    assert_response :not_found
  end
end
