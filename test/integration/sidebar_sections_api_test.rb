require "test_helper"

# PCORE-241: /api/v1/sidebar_sections lists, creates, updates and deletes the
# current user's sections in the current organization, and
# PATCH /api/v1/channels/:id/sidebar_section lists a channel under one. Each
# user's sections are private: another user's section id is a 404.
class SidebarSectionsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("sections-api-me@example.com", "Sections Me")
    @other = create_user("sections-api-other@example.com", "Sections Other")
    @organization = create_organization("Sections Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("sections-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def create_section(name)
    post "/api/v1/sidebar_sections", params: { sidebar_section: { name: name } }, as: :json
    response.parsed_body["sidebar_section"]
  end

  def move(channel, section_id)
    patch "/api/v1/channels/#{channel.id}/sidebar_section", params: { sidebar_section_id: section_id }, as: :json
  end

  def listed_section_id(channel, path = "/api/v1/channels")
    get path, as: :json
    response.parsed_body["channels"].find { |c| c["id"] == channel.id }&.fetch("sidebar_section_id")
  end

  test "create, list, rename, collapse, reorder and delete a section" do
    projects = create_section("Projects")
    assert_response :created
    assert_equal({ "name" => "Projects", "position" => 0, "collapsed" => false }, projects.except("id"))
    later = create_section("Later")

    get "/api/v1/sidebar_sections", as: :json
    assert_equal %w[Projects Later], response.parsed_body["sidebar_sections"].map { |s| s["name"] }

    patch "/api/v1/sidebar_sections/#{later['id']}", params: { sidebar_section: { name: "Someday", collapsed: true, position: 0 } }, as: :json
    assert_response :success
    assert_equal({ "id" => later["id"], "name" => "Someday", "position" => 0, "collapsed" => true }, response.parsed_body["sidebar_section"])

    get "/api/v1/sidebar_sections", as: :json
    assert_equal [ [ "Someday", 0 ], [ "Projects", 1 ] ], response.parsed_body["sidebar_sections"].map { |s| [ s["name"], s["position"] ] }

    move(@channel, projects["id"])
    delete "/api/v1/sidebar_sections/#{projects['id']}", as: :json
    assert_response :success
    assert_nil listed_section_id(@channel)
    assert_equal [ "Someday" ], @user.sidebar_sections.pluck(:name)
  end

  test "a blank name is a 422" do
    post "/api/v1/sidebar_sections", params: { sidebar_section: { name: "  " } }, as: :json
    assert_response :unprocessable_entity
    assert_equal 0, SidebarSection.count
  end

  test "move a channel into a section and back out, for the current user only" do
    section = create_section("Projects")

    move(@channel, section["id"])
    assert_response :success
    assert_equal({ "success" => true, "sidebar_section_id" => section["id"], "starred" => false }, response.parsed_body)
    assert_equal section["id"], listed_section_id(@channel)
    get "/api/v1/channels/#{@channel.id}", as: :json
    assert_equal section["id"], response.parsed_body.dig("channel", "sidebar_section_id")
    assert_nil @other.channel_memberships.find_by(channel: @channel).sidebar_section_id

    move(@channel, nil)
    assert_response :success
    assert_nil listed_section_id(@channel)
  end

  test "another user's section ids are rejected" do
    theirs = SidebarSection.create!(user: @other, organization: @organization, name: "Theirs")
    other_membership = @other.channel_memberships.find_by(channel: @channel)
    other_membership.update!(sidebar_section: theirs)

    get "/api/v1/sidebar_sections", as: :json
    assert_equal [], response.parsed_body["sidebar_sections"]

    patch "/api/v1/sidebar_sections/#{theirs.id}", params: { sidebar_section: { name: "Mine now" } }, as: :json
    assert_response :not_found
    delete "/api/v1/sidebar_sections/#{theirs.id}", as: :json
    assert_response :not_found
    move(@channel, theirs.id)
    assert_response :not_found

    assert_equal "Theirs", theirs.reload.name
    assert_nil @user.channel_memberships.find_by(channel: @channel).sidebar_section_id
    assert_equal theirs.id, other_membership.reload.sidebar_section_id
  end

  test "a section from another organization is rejected" do
    other_org = Organization.create!(name: "Sections Api Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: @user, organization: other_org, role: "member")
    elsewhere = SidebarSection.create!(user: @user, organization: other_org, name: "Elsewhere")

    get "/api/v1/sidebar_sections", as: :json
    assert_equal [], response.parsed_body["sidebar_sections"]
    move(@channel, elsewhere.id)
    assert_response :not_found
    patch "/api/v1/sidebar_sections/#{elsewhere.id}", params: { sidebar_section: { collapsed: true } }, as: :json
    assert_response :not_found
  end

  test "a channel is either starred or in a section, not both" do
    section = create_section("Projects")
    patch "/api/v1/channels/#{@channel.id}/star", params: { starred: true }, as: :json

    move(@channel, section["id"])
    assert_equal false, response.parsed_body["starred"]

    patch "/api/v1/channels/#{@channel.id}/star", params: { starred: true }, as: :json
    assert_equal({ "success" => true, "starred" => true, "sidebar_section_id" => nil }, response.parsed_body)
    assert_nil listed_section_id(@channel)

    # Taking it out of a section that it isn't in keeps the star
    move(@channel, nil)
    assert_equal true, response.parsed_body["starred"]
  end

  test "a user cannot file a channel they are not a member of" do
    section = create_section("Projects")
    public_channel = create_channel("sections-api-not-mine")
    private_channel = Channel.create!(name: "sections-api-private", kind: :private_channel,
      organization: @organization, created_by: @other)
    @created_objects << private_channel
    ChannelMembership.create!(user: @other, channel: private_channel)

    move(public_channel, section["id"])
    assert_response :forbidden
    move(private_channel, section["id"])
    assert_response :not_found
  end

  test "a DM in a section is listed even when it isn't one of the 5 most recent" do
    section = create_section("People")
    dms = 6.times.map do |i|
      person = create_user("sections-api-dm-#{i}@example.com", "Person #{i}")
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      dm = Channel.find_or_create_dm([ @user.id, person.id ], @organization)
      dm.update!(last_message_at: i.hours.ago)
      dm
    end

    move(dms.last, section["id"])
    assert_response :success

    get "/api/v1/channels/direct_messages", as: :json
    assert_equal dms.map(&:id), response.parsed_body["channels"].map { |c| c["id"] }
    assert_equal section["id"], listed_section_id(dms.last, "/api/v1/channels/direct_messages")
  end
end
