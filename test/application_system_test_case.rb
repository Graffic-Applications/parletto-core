require "test_helper"

class ApplicationSystemTestCase < ActionDispatch::SystemTestCase
  driven_by :selenium, using: :headless_chrome, screen_size: [ 1400, 1400 ]

  # System tests drive a real browser, so log in through the login page
  # rather than posting to the session endpoint like integration tests do.
  def log_in_as(user, password: "password123")
    visit login_path

    fill_in "email", with: user.email
    fill_in "password", with: password
    click_button "Login"

    # The login form submits with fetch and then navigates client-side, so
    # wait for the navigation before the test visits another page.
    assert_no_current_path login_path
  end
end
