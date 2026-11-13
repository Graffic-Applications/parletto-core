require "test_helper"

class ApplicationSystemTestCase < ActionDispatch::SystemTestCase
  driven_by :selenium, using: :headless_chrome, screen_size: [ 1400, 1400 ] do |options|
    # Each test worker reuses one Chrome. Once a test has logged in, Chrome's
    # password manager (save prompt, leak check of "parletto-demo-42") can open
    # browser UI that keeps the keyboard. Later tests' fill_in then types into
    # nothing: the page gets focus but no key events, the login form submits
    # empty fields and the test stays on /login. Turn the password manager off.
    options.add_preference("credentials_enable_service", false)
    options.add_preference("profile.password_manager_enabled", false)
    options.add_preference("profile.password_manager_leak_detection", false)
    # Keep the browser console readable so tests can assert it stays clean.
    options.add_option("goog:loggingPrefs", { browser: "ALL" })
  end

  # Every visit boots the React app: the session check, the organization
  # guard (list, then switch), and the page's own fetch all run one after
  # another before a page's first control renders. That takes about 0.1s on
  # an idle machine but passed Capybara's default 2s on a loaded one, and
  # find/fill_in failed on a page still showing "Loading..." (PCORE-148).
  # Matchers return as soon as the element shows up, so this only lengthens
  # how long a real failure takes to report.
  Capybara.default_max_wait_time = 5

  # The reused Chrome also keeps localStorage between tests, and the rolled
  # back database hands out the same ids again, so a composer draft from one
  # test showed as a "Draft" label in the next test's sidebar (PCORE-236).
  # Leaving a page with a composer can itself save a pending draft (it
  # flushes on pagehide), so first move to a static page of the app, where
  # nothing writes, and clear the storage there, before the session reset.
  def before_teardown
    super
  ensure
    clear_app_storage
  end

  def clear_app_storage
    visit "/robots.txt"
    execute_script("localStorage.clear(); sessionStorage.clear()")
  end

  # Console errors and failed requests (e.g. a 401) the page logged since the
  # last call. Reading the log clears it.
  def browser_console_errors
    page.driver.browser.logs.get(:browser).select { |entry| entry.level == "SEVERE" }.map(&:message)
  end

  # Picks an action from a message's hover bar "More actions" menu
  # (PCORE-415). The menu is rendered into <body>, outside the message.
  def choose_message_action(message, action)
    message.hover
    within(message) { find("button[aria-label='More actions']").click }
    within("[role='menu'][aria-label='More actions']") do
      find("[role='menuitem']", text: action, exact_text: true).click
    end
  end

  # System tests drive a real browser, so log in through the login page
  # rather than posting to the session endpoint like integration tests do.
  def log_in_as(user, password: "parletto-demo-42")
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
