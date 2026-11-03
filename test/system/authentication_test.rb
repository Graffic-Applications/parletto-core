require "application_system_test_case"

class AuthenticationTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-authentication@example.com", "Test User One")
  end

  test "user can register" do
    visit signup_path

    fill_in "name", with: "New User"
    fill_in "email", with: "newuser@example.com"
    fill_in "password", with: "parletto-demo-42"
    fill_in "password_confirmation", with: "parletto-demo-42"

    click_button "Sign up"

    assert_current_path %r{\A/onboarding/organizations}
    assert User.exists?(email: "newuser@example.com")
  end

  test "user can login" do
    organization = Organization.create!(name: "Login Organization")
    OrganizationMembership.create!(user: @user, organization: organization, role: "owner")

    visit login_path

    fill_in "email", with: @user.email
    fill_in "password", with: "parletto-demo-42"
    click_button "Login"

    assert_current_path %r{\A/organizations/#{organization.id}}
  end

  test "logged-out visitors see no console errors on the login and sign-up pages" do
    # Chrome is shared between tests, so drop anything an earlier test logged.
    browser_console_errors

    visit login_path
    assert_button "Login"
    assert_empty browser_console_errors

    visit signup_path
    assert_button "Sign up"
    assert_empty browser_console_errors
  end

  test "user sees an error with the wrong password" do
    visit login_path

    fill_in "email", with: @user.email
    fill_in "password", with: "wrong-password"
    click_button "Login"

    assert_text "Try another email address or password."
    assert_current_path login_path
  end

  test "user can logout" do
    log_in_as(@user)

    visit user_settings_path
    click_button "Logout"

    assert_current_path login_path
    visit user_settings_path
    assert_current_path login_path
  end

  # PCORE-167
  test "user can change their password in settings and sign in with it" do
    log_in_as(@user)

    visit user_settings_about_path
    fill_in "Current password", with: "parletto-demo-42"
    fill_in "New password", with: "changed-secret-1"
    fill_in "Confirm new password", with: "changed-secret-1"
    click_button "Change password"

    assert_text "You've been signed out on your other devices and browsers."
    assert @user.reload.authenticate("changed-secret-1")

    click_button "Logout"
    assert_current_path login_path

    log_in_as(@user, password: "changed-secret-1")
    visit user_settings_path
    assert_no_current_path login_path
  end

  # PCORE-168
  test "user can delete their account and can no longer sign in" do
    log_in_as(@user)

    visit user_settings_about_path
    click_button "Delete account"
    within "[role=dialog]" do
      assert_text "Delete your account?"
      fill_in "Current password", with: "parletto-demo-42"
      click_button "Delete my account"
    end

    assert_current_path login_path
    assert_text "Your account has been deleted."
    # Screen readers get the flash from a polite live region (PCORE-188).
    assert_selector "[role=status]", text: "Your account has been deleted.", visible: :all
    assert @user.reload.deleted?
    assert_equal "Deleted user", @user.name

    fill_in "email", with: "test1-authentication@example.com"
    fill_in "password", with: "parletto-demo-42"
    click_button "Login"
    assert_text "Try another email address or password."
  end

  test "user can reset password" do
    visit new_password_path

    fill_in "email_address", with: @user.email
    click_button "Email reset instructions"

    assert_text "Password reset instructions sent"
    assert_no_text "Failed to send reset instructions. Please try again."
  end
end
