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

  # PCORE-167: email and password changes need the current password.
  test "an email change without the current password is refused and changes nothing" do
    patch user_settings_path, params: { user: { name: "Updated Name", email: "taken-over@example.com" } }

    assert_response :unprocessable_entity
    assert_equal "Current password is incorrect", flash[:alert]
    @user.reload
    assert_equal "test1-user-settings@example.com", @user.email
    assert_equal "Test User One", @user.name
  end

  test "an email change with a wrong current password is refused" do
    patch user_settings_path, params: { current_password: "wrong-password", user: { email: "taken-over@example.com" } }, as: :json

    assert_response :unprocessable_entity
    assert_equal [ "Current password is incorrect" ], response.parsed_body["errors"]
    assert_equal "test1-user-settings@example.com", @user.reload.email
  end

  test "an email change with the current password saves" do
    patch user_settings_path, params: { user: { email: "new-address@example.com", current_password: "parletto-demo-42" } }

    assert_redirected_to user_settings_path
    assert_equal "new-address@example.com", @user.reload.email
  end

  test "a password change without or with a wrong current password is refused" do
    other_session = @user.sessions.create!(user_agent: "Other browser", last_seen_at: Time.current)

    [ nil, "wrong-password" ].each do |current_password|
      patch user_settings_path,
        params: { current_password: current_password, user: { password: "new-secret-1", password_confirmation: "new-secret-1" } }, as: :json

      assert_response :unprocessable_entity
      assert_equal [ "Current password is incorrect" ], response.parsed_body["errors"]
    end
    assert @user.reload.authenticate("parletto-demo-42")
    assert Session.exists?(other_session.id)
  end

  test "a password change with the current password saves and signs out other sessions" do
    other_session = @user.sessions.create!(user_agent: "Other browser", last_seen_at: Time.current)

    patch user_settings_path,
      params: { current_password: "parletto-demo-42", user: { password: "new-secret-1", password_confirmation: "new-secret-1" } }

    assert_redirected_to user_settings_path
    assert @user.reload.authenticate("new-secret-1")
    assert_not Session.exists?(other_session.id)
    assert_equal 1, @user.sessions.count
  end

  # PCORE-172
  test "the JSON update response leaves out password_digest" do
    patch user_settings_path, params: { user: { name: "Updated Name" } }, as: :json

    assert_response :success
    user = response.parsed_body["user"]
    assert_equal "Updated Name", user["name"]
    assert_equal @user.email, user["email"]
    assert_not_includes user.keys, "password_digest"
    assert_not_includes response.body, @user.reload.password_digest
  end

  test "should upload photo" do
    skip "Requires file fixture setup"
    # Would need actual file upload test
  end
end
