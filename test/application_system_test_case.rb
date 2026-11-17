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
  # find/fill_in failed on a page still showing "Loading...".
  # Matchers return as soon as the element shows up, so this only lengthens
  # how long a real failure takes to report.
  Capybara.default_max_wait_time = 5

  # The reused Chrome also keeps localStorage between tests, and the rolled
  # back database hands out the same ids again, so a composer draft from one
  # test showed as a "Draft" label in the next test's sidebar.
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

  # Picks an action from a message's hover bar "More actions" menu.
  # The menu is rendered into <body>, outside the message.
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

  # Live updates, and the catch-up after a reconnect, need the page to be
  # subscribed to NotificationsChannel. ActionCable.server.connections.any?
  # doesn't prove that: the connection of the page log_in_as left stays open
  # on the server after the next visit, and a connection lists a subscription
  # before its confirmation is sent. A drop before the confirmation reached the
  # page is the page's first connect, not a reconnect, so nothing caught up.
  # Runs the block (a visit) and waits until a connection opened since then
  # has confirmed the subscription; returns that connection.
  def await_cable_subscription(timeout: Capybara.default_max_wait_time, &block)
    known = ActionCable.server.connections.dup
    confirmed = Queue.new
    subscriber = ActiveSupport::Notifications.subscribe("transmit_subscription_confirmation.action_cable") do |*, payload|
      # Sent from the worker thread serving that connection
      confirmed << ActionCable::Server::Worker.connection if payload[:channel_class] == "NotificationsChannel"
    end
    block.call
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + timeout
    loop do
      left = deadline - Process.clock_gettime(Process::CLOCK_MONOTONIC)
      flunk "The page did not subscribe to NotificationsChannel within #{timeout}s" if left <= 0
      connection = confirmed.pop(timeout: [ left, 0.5 ].min)
      return connection if connection && !known.include?(connection)
      yield_while_awaiting_cable
    end
  ensure
    ActiveSupport::Notifications.unsubscribe(subscriber) if subscriber
  end

  # The server drops the page's cable connection, as when the network goes
  # away, and the page reconnects and subscribes again; returns the new
  # connection. Left alone, ActionCable's monitor reopens it on its first
  # poll at least 6 s after the drop (stale threshold 6 s, polled every
  # 6-12 s), 6 to 15 s later, which raced the tests' 15 s waits. The page
  # coming back to the foreground reopens it at once, so signal that until
  # it does; the app's reconnect handling is the same either way.
  def drop_cable_connection(connection)
    @reopen_cable = true
    await_cable_subscription { connection.close(reason: "test", reconnect: true) }
  ensure
    @reopen_cable = false
  end

  private
    def yield_while_awaiting_cable
      return unless @reopen_cable

      execute_script("document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))")
    end
end
