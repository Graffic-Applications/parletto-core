require "application_system_test_case"

# PCORE-271: turning on two-factor sign-in in Settings, signing in with a code
# and with a recovery code, and turning it off again.
class TwoFactorSignInSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("two-factor-system@example.com", "Two Factor")
  end

  def current_code
    ROTP::TOTP.new(@user.reload.otp_secret).now
  end

  def log_in_with_password
    visit login_path
    fill_in "email", with: @user.email
    fill_in "password", with: "parletto-demo-42"
    assert_field "email", with: @user.email
    click_button "Login"
    assert_current_path "/login/two-factor"
  end

  test "member turns on two-factor sign-in, signs in with a code and a recovery code, then turns it off" do
    log_in_as(@user)
    visit user_settings_about_path

    click_button "Set up two-factor sign-in"
    assert_selector "[aria-label='QR code for your authenticator app'] svg"
    secret = find("[data-testid='two-factor-secret']").text
    assert_equal @user.reload.otp_secret, secret

    fill_in "6-digit code from your app", with: current_code
    fill_in "two_factor_current_password", with: "parletto-demo-42"
    click_button "Turn on"

    assert_text "Save these recovery codes somewhere safe."
    recovery_codes = all("[aria-label='Recovery codes'] li").map(&:text)
    assert_equal 10, recovery_codes.size
    assert @user.reload.two_factor_enabled?
    click_button "I've saved my codes"
    assert_text "Two-factor sign-in is on. You have 10 unused recovery codes."

    # Signing in now asks for a code after the password
    click_button "Logout"
    assert_current_path login_path
    log_in_with_password
    fill_in "Code", with: "000000"
    click_button "Verify"
    assert_text "That code didn't work. Try again."
    assert_current_path "/login/two-factor"

    travel 30.seconds do
      fill_in "Code", with: current_code
      click_button "Verify"
      assert_no_current_path %r{\A/login}
    end

    # A recovery code works instead
    visit user_settings_path
    click_button "Logout"
    assert_current_path login_path
    log_in_with_password
    fill_in "Code", with: recovery_codes.first
    click_button "Verify"
    assert_no_current_path %r{\A/login}

    visit user_settings_about_path
    assert_text "You have 9 unused recovery codes."
    travel 60.seconds do
      fill_in "Code from your app or a recovery code", with: current_code
      click_button "Turn off two-factor sign-in"
      assert_button "Set up two-factor sign-in"
    end
    assert_not @user.reload.two_factor_enabled?
  end
end
