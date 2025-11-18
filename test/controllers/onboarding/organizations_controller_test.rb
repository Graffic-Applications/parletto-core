require "test_helper"

class Onboarding::OrganizationsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-onboarding-organizations@example.com", "Test User One")
    log_in_as @user
  end

  test "should get index" do
    get onboarding_organizations_path
    assert_response :redirect
    assert_redirected_to onboarding_organizations_create_path
  end

  test "should get create" do
    get onboarding_organizations_create_path
    assert_response :success
  end
end
