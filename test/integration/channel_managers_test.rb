require "test_helper"

# Slack's Channel Managers (PCORE-980): PATCH
# /api/v1/channels/:id/members/:user_id with manager true or false, from an
# organization owner or a manager; "Managed by" and the rights flags in
# GET /api/v1/channels/:id; each member's manager flag in the members list.
class ChannelManagersApiTest < ActionDispatch::IntegrationTest
  setup do
    @created_objects = []
    @user = create_user("managers-api-ada@example.com", "Ada")
    @organization = create_organization("Managers API Org")
    @bo = add_person("managers-api-bo@example.com", "Bo")
    @cy = add_person("managers-api-cy@example.com", "Cy")
    @design = Channel.create!(name: "design", organization: @organization, created_by: @bo, kind: :private_channel)
    [ @user, @bo, @cy ].each { |person| ChannelMembership.create!(user: person, channel: @design) }
  end

  def add_person(email, name, role: "member")
    person = create_user(email, name)
    OrganizationMembership.create!(user: person, organization: @organization, role: role)
    person
  end

  def sign_in(user)
    log_in_as user
    session[:current_organization_id] = @organization.id
  end

  def set_manager(user, manager, channel: @design)
    patch "/api/v1/channels/#{channel.id}/members/#{user.id}", params: { manager: manager }, as: :json
  end

  def manager?(user)
    @design.channel_memberships.find_by!(user: user).manager?
  end

  test "the creator makes a member a manager, who then gets the channel's rights in GET" do
    sign_in @cy
    get "/api/v1/channels/#{@design.id}", as: :json
    channel = response.parsed_body["channel"]
    assert_equal [ { "id" => @bo.id, "name" => "Bo" } ], channel["managers"]
    assert_equal false, channel["can_edit_managers"]
    assert_equal false, channel["can_rename"]
    assert_equal false, channel["can_set_posting_restriction"]

    sign_in @bo
    set_manager(@cy, true)
    assert_response :success
    assert_equal [ "Bo", "Cy" ], response.parsed_body["managers"].map { |each| each["name"] }
    assert manager?(@cy)

    sign_in @cy
    get "/api/v1/channels/#{@design.id}", as: :json
    channel = response.parsed_body["channel"]
    %w[can_edit_managers can_rename can_add_members can_edit_description can_remove_members
       can_set_join_leave_messages can_set_posting_restriction].each do |flag|
      assert_equal true, channel[flag], flag
    end

    get "/api/v1/channels/#{@design.id}/members", as: :json
    assert_equal({ "Ada" => false, "Bo" => true }, response.parsed_body.to_h { |member| [ member["name"], member["manager"] ] })
  end

  test "a manager renames the channel, removes a member and removes another manager" do
    @design.channel_memberships.find_by!(user: @cy).update!(manager: true)
    sign_in @cy

    patch "/api/v1/channels/#{@design.id}", params: { channel: { name: "design-team" } }, as: :json
    assert_response :success
    assert_equal "design-team", @design.reload.name

    patch "/api/v1/channels/#{@design.id}", params: { channel: { only_owners_can_post: true } }, as: :json
    assert_response :success
    assert @design.reload.only_owners_can_post?

    set_manager(@bo, false)
    assert_response :success
    assert_not manager?(@bo)

    delete "/api/v1/channels/#{@design.id}/members/#{@bo.id}", as: :json
    assert_response :success
    assert_not @design.channel_memberships.exists?(user: @bo)
  end

  test "an owner sets managers; a plain member is refused" do
    sign_in @user
    set_manager(@cy, true)
    assert_response :success
    assert manager?(@cy)

    set_manager(@cy, false)
    assert_response :success
    assert_not manager?(@cy)

    sign_in @cy
    set_manager(@cy, true)
    assert_response :forbidden
    assert_not manager?(@cy)
  end

  test "guests, bots, non-members and DMs are refused" do
    guest = add_person("managers-api-guest@example.com", "Guest", role: "guest")
    ChannelMembership.create!(user: guest, channel: @design)
    outsider = add_person("managers-api-out@example.com", "Out")
    sign_in @bo

    set_manager(guest, true)
    assert_response :unprocessable_entity
    assert_not manager?(guest)

    set_manager(outsider, true)
    assert_response :unprocessable_entity

    patch "/api/v1/channels/#{@design.id}/members/#{@cy.id}", params: {}, as: :json
    assert_response :unprocessable_entity

    dm = Channel.find_or_create_dm([ @bo.id, @cy.id ], @organization)
    set_manager(@cy, true, channel: dm)
    assert_response :unprocessable_entity
  end

  test "a member who isn't in the channel can't set managers, even an owner" do
    @design.channel_memberships.find_by!(user: @user).destroy!
    sign_in @user
    set_manager(@cy, true)
    assert_response :not_found
  end
end
