require "test_helper"

# PCORE-223: /api/v1/user_groups is scoped to the current organization. Any
# member lists the groups; only owners (admins) create, edit and delete.
class UserGroupsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("groups-api-owner@example.com", "Groups Api Owner")
    @member = create_user("groups-api-member@example.com", "Groups Api Member")
    @organization = create_organization("Groups Api Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @group = UserGroup.create!(organization: @organization, handle: "designers", name: "Design team")
    @group.member_ids = [ @member.id ]
  end

  test "an owner creates a group with members" do
    log_in_as @user

    post "/api/v1/user_groups", params: { user_group: { handle: "Ops", name: "Operations", member_ids: [ @user.id, @member.id ] } }, as: :json

    assert_response :created
    body = response.parsed_body["user_group"]
    assert_equal "ops", body["handle"]
    assert_equal 2, body["member_count"]
    assert_equal [ @user.id, @member.id ].sort, @organization.user_groups.find_by(handle: "ops").user_ids.sort
  end

  test "an invalid handle is a 422 with the errors" do
    log_in_as @user

    post "/api/v1/user_groups", params: { user_group: { handle: "here", name: "Here" } }, as: :json

    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "Handle is reserved"
  end

  test "an owner renames, edits members and deletes" do
    log_in_as @user

    patch "/api/v1/user_groups/#{@group.id}", params: { user_group: { name: "Designers", member_ids: [ @user.id ] } }, as: :json
    assert_response :success
    assert_equal "Designers", @group.reload.name
    assert_equal [ @user.id ], @group.user_ids

    patch "/api/v1/user_groups/#{@group.id}", params: { user_group: { member_ids: [] } }, as: :json
    assert_response :success
    assert_empty @group.reload.user_ids

    delete "/api/v1/user_groups/#{@group.id}", as: :json
    assert_response :success
    assert_not UserGroup.exists?(@group.id)
  end

  test "a member lists the groups but can't change them" do
    log_in_as @member

    get "/api/v1/user_groups", as: :json
    assert_response :success
    assert_equal [ { "id" => @group.id, "handle" => "designers", "name" => "Design team", "member_ids" => [ @member.id ], "member_count" => 1 } ],
      response.parsed_body["user_groups"]

    post "/api/v1/user_groups", params: { user_group: { handle: "ops", name: "Ops" } }, as: :json
    assert_response :forbidden
    patch "/api/v1/user_groups/#{@group.id}", params: { user_group: { name: "Mine" } }, as: :json
    assert_response :forbidden
    delete "/api/v1/user_groups/#{@group.id}", as: :json
    assert_response :forbidden

    assert_equal "Design team", @group.reload.name
    assert_not @organization.user_groups.exists?(handle: "ops")
  end

  test "another organization's group is a 404, even for its owner" do
    other_owner = create_user("groups-api-other@example.com", "Groups Api Other")
    other_org = Organization.create!(name: "Groups Api Other Org")
    OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    log_in_as other_owner

    get "/api/v1/user_groups", as: :json
    assert_equal [], response.parsed_body["user_groups"]
    patch "/api/v1/user_groups/#{@group.id}", params: { user_group: { name: "Taken" } }, as: :json
    assert_response :not_found
    delete "/api/v1/user_groups/#{@group.id}", as: :json
    assert_response :not_found
    assert UserGroup.exists?(@group.id)
  end

  test "signed out is turned away" do
    get "/api/v1/user_groups", as: :json
    assert_not_equal 200, response.status
  end

  test "the groups settings page is for owners" do
    log_in_as @member
    get "/organizations/#{@organization.id}/settings/groups"
    assert_redirected_to channels_path

    log_in_as @user
    get "/organizations/#{@organization.id}/settings/groups"
    assert_response :success
  end
end
