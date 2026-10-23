require "test_helper"

class UserSettingsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-user-settings@example.com", "Test User One")
    log_in_as(@user)
  end

  test "should get index" do
    get user_settings_path
    assert_response :success
  end

  test "should get notifications" do
    get user_settings_notifications_path
    assert_response :success
  end

  # The About Me page is a React route; reloading it must render the app shell, not a 404.
  test "should get about" do
    get user_settings_about_path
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

  test "should turn link previews off and on" do
    assert @user.show_link_previews

    patch user_settings_path, params: { user: { show_link_previews: "0" } }
    assert_not @user.reload.show_link_previews

    patch user_settings_path, params: { user: { show_link_previews: "1" } }, as: :json
    assert @user.reload.show_link_previews
    assert_equal true, response.parsed_body.dig("user", "show_link_previews")
  end

  test "the current user API returns and updates show_link_previews" do
    get "/api/v1/users/current", as: :json
    assert_equal true, response.parsed_body.dig("user", "show_link_previews")

    patch "/api/v1/users/current", params: { show_link_previews: false }, as: :json
    assert_response :success
    assert_equal false, response.parsed_body.dig("user", "show_link_previews")
    assert_not @user.reload.show_link_previews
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
