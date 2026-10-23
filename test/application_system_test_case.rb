require "test_helper"

class ApplicationSystemTestCase < ActionDispatch::SystemTestCase
  driven_by :selenium, using: :headless_chrome, screen_size: [ 1400, 1400 ] do |options|
    # Each test worker reuses one Chrome. Once a test has logged in, Chrome's
    # password manager (save prompt, leak check of "password123") can open
    # browser UI that keeps the keyboard. Later tests' fill_in then types into
    # nothing: the page gets focus but no key events, the login form submits
    # empty fields and the test stays on /login. Turn the password manager off.
    options.add_preference("credentials_enable_service", false)
    options.add_preference("profile.password_manager_enabled", false)
    options.add_preference("profile.password_manager_leak_detection", false)
    # Keep the browser console readable so tests can assert it stays clean.
    options.add_option("goog:loggingPrefs", { browser: "ALL" })
  end

  # Console errors and failed requests (e.g. a 401) the page logged since the
  # last call. Reading the log clears it.
  def browser_console_errors
    page.driver.browser.logs.get(:browser).select { |entry| entry.level == "SEVERE" }.map(&:message)
  end

  # System tests drive a real browser, so log in through the login page
  # rather than posting to the session endpoint like integration tests do.
  def log_in_as(user, password: "password123")
    visit login_path

    fill_in "email", with: user.email
    fill_in "password", with: password
    # If typing was lost, fail here with the field value rather than later
    # with "expected /login not to equal /login".
    assert_field "email", with: user.email
    click_button "Login"

    # The login form submits with fetch and then navigates client-side, so
    # wait for the navigation before the test visits another page.
    assert_no_current_path login_path
  end
end
