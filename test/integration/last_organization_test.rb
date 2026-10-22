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

  private

  def log_in
    post session_path, params: { session: { email: @user.email, password: "password123" } }
  end

  # Log out, then drop all cookies so the next login starts from an empty session
  def log_out_and_start_fresh
    delete logout_path
    reset!
  end
end
