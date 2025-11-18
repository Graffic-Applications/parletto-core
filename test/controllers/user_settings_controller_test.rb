require "test_helper"

class UserSettingsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-user-settings@example.com", "Test User One")
    log_in_as(@user)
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
    get user_settings_path
    assert_response :success
  end

  test "should update user profile" do
    patch user_settings_path, params: {
      user: { name: "Updated Name", description: "New description" }
    }

    assert_redirected_to user_settings_path
    @user.reload
    assert_equal "Updated Name", @user.name
  end

  test "should not update with invalid data" do
    patch user_settings_path, params: {
      user: { name: "" }
    }

    assert_response :unprocessable_entity
  end

  test "should upload photo" do
    skip "Requires file fixture setup"
    # Would need actual file upload test
  end
end
