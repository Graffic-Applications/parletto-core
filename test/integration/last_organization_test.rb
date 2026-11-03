require "test_helper"

class LastOrganizationTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test-last-organization@example.com", "Test User")
    @org1 = create_organization("Org One")
    @org2 = create_organization("Org Two")
  end

  test "switching organizations records the last organization" do
    log_in

    patch switch_organization_path(@org2)
    assert_equal @org2.id, @user.reload.last_organization_id

    get organization_organization_root_path(@org1)
    assert_equal @org1.id, @user.reload.last_organization_id

    patch switch_api_v1_organization_path(@org2), as: :json
    assert_equal @org2.id, @user.reload.last_organization_id
  end

  test "logging out and back in reopens the last organization" do
    log_in
    get organization_organization_root_path(@org2)
    log_out_and_start_fresh

    log_in
    assert_redirected_to organization_organization_root_path(@org2)

    get root_path
    assert_equal @org2.id, session[:current_organization_id]
  end

  test "falls back to the first organization when no longer a member of the last one" do
    log_in
    get organization_organization_root_path(@org2)
    log_out_and_start_fresh

    OrganizationMembership.find_by!(user: @user, organization: @org2).destroy!

    log_in
    assert_redirected_to root_path

    get root_path
    assert_equal @org1.id, session[:current_organization_id]
  end

  test "organizations index returns the current organization id" do
    log_in
    get organization_organization_root_path(@org2)

    get api_v1_organizations_path, as: :json
    assert_response :success
    assert_equal @org2.id, response.parsed_body["current_organization_id"]
  end

  test "organizations index falls back to the last organization in a fresh session" do
    log_in
    get organization_organization_root_path(@org2)
    log_out_and_start_fresh

    log_in
    get api_v1_organizations_path, as: :json
    assert_equal @org2.id, response.parsed_body["current_organization_id"]
  end

  test "creating an organization through the API records it as the last organization" do
    log_in

    post api_v1_organizations_path, params: { organization: { name: "Org Three" } }, as: :json
    assert_response :success
    new_org = Organization.find(response.parsed_body["organization"]["id"])
    @created_objects << new_org
    assert_equal new_org.id, @user.reload.last_organization_id
  end

  test "creating an organization during onboarding records it as the last organization" do
    log_in

    post onboarding_organizations_create_path, params: { organization: { name: "Org Four" } }, as: :json
    assert_response :success
    new_org = Organization.find(response.parsed_body["organization"]["id"])
    @created_objects << new_org
    assert_equal new_org.id, @user.reload.last_organization_id
  end

  test "creating a second organization during onboarding makes it the current organization" do
    log_in
    get organization_organization_root_path(@org1)
    assert_equal @org1.id, session[:current_organization_id]

    # Named so it sorts after the existing organizations in the name-ordered list
    post onboarding_organizations_create_path, params: { organization: { name: "Zeta Org" } }, as: :json
    assert_response :success
    new_org = Organization.find(response.parsed_body["organization"]["id"])
    @created_objects << new_org

    get api_v1_organizations_path, as: :json
    assert_response :success
    assert_equal new_org.id, response.parsed_body["current_organization_id"]
    assert_equal new_org.id, @user.reload.last_organization_id
  end

  private

  def log_in
    post session_path, params: { session: { email: @user.email, password: "parletto-demo-42" } }
  end

  # Log out, then drop all cookies so the next login starts from an empty session
  def log_out_and_start_fresh
    delete logout_path
    reset!
  end
end
