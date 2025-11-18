require "test_helper"

class Onboarding::OrganizationsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-onboarding-organizations@example.com", "Test User One")
    log_in_as @user
  end

  def teardown
    # Clean up in reverse order of dependencies
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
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
