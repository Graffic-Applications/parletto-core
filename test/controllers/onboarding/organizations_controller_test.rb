require "test_helper"

class Onboarding::OrganizationsControllerTest < ActionDispatch::IntegrationTest
  test "should get index" do
    get onboarding_organizations_index_url
    assert_response :success
  end

  test "should get create" do
    get onboarding_organizations_create_url
    assert_response :success
  end
end
