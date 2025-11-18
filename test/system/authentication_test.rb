require "application_system_test_case"

class AuthenticationTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-authentication@example.com", "Test User One")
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

    fill_in "Email", with: @user.email
    click_button "Send reset instructions"

    assert_text "If your email address exists"
  end
end
