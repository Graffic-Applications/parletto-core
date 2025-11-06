require "test_helper"

class Onboarding::OrganizationsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @user = users(:one)
    log_in_as(@user)
  end

  test "should get index" do
    get onboarding_organizations_path
    assert_response :success
  end

  test "should get create" do
    get onboarding_organizations_create_path
    assert_response :success
  end

  private

  def log_in_as(user)
    post login_path, params: { session: { email: user.email, password: "password123" } }
  end
end
