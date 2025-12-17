require "application_system_test_case"

class AuthenticationTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-authentication@example.com", "Test User One")
  end

  test "user can register" do
    visit new_user_path

    fill_in "Full Name", with: "New User"
    fill_in "Email Address", with: "newuser@example.com"
    fill_in "password", with: "password123"
    fill_in "password_confirmation", with: "password123"

    click_button "Create User"

    assert_text "Create Organization"
  end

  test "user can login" do
    log_in_as(@user)
    assert_current_path "/onboarding/organizations/create"
  end

  test "user can logout" do
    log_in_as(@user)

    visit "/user/settings"
    assert_selector "button", text: "Logout"
    click_button "Logout"

    assert_current_path "/login"
  end

  test "user can reset password" do
    visit new_password_path

    fill_in "Email Address", with: @user.email
    click_button "Email reset instructions"

    assert_text "Password reset instructions sent"
    assert_no_text "Failed to send reset instructions. Please try again."
  end
end
