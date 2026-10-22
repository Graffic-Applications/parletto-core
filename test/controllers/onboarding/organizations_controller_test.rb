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

  test "index JSON includes each organization's member count" do
    org = create_organization("Counted Org")
    other = create_user("test2-onboarding-organizations@example.com", "Test User Two")
    OrganizationMembership.create!(user: other, organization: org, role: "member")

    get onboarding_organizations_path, as: :json
    assert_response :success

    listed = response.parsed_body["organizations"].find { |o| o["id"] == org.id }
    assert_equal 2, listed["member_count"]
    assert listed["is_member"]
  end
end
