require "application_system_test_case"

class AuthenticationTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-authentication@example.com", "Test User One")
  end

  test "user can register" do
    visit new_user_path

    fill_in "Name", with: "New User"
    fill_in "Email", with: "newuser@example.com"
    fill_in "Password", with: "password123"
    fill_in "Password confirmation", with: "password123"

    click_button "Sign up"

    assert_text "User was successfully created"
  end

  test "user can login" do
    visit new_session_path

    fill_in "Email", with: @user.email
    fill_in "Password", with: "password123"

    click_button "Log in"

    assert_current_path channels_path
  end

  test "user can logout" do
    log_in_as(@user)

    visit channels_path
    click_link "Logout"

    assert_current_path new_session_path
  end

  test "user can reset password" do
    visit new_password_path

    fill_in "Email Address", with: @user.email
    click_button "Email reset instructions"

    assert_text "Password reset instructions sent"
    assert_no_text "Failed to send reset instructions. Please try again."
  end
end
