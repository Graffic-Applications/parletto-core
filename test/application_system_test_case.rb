require "test_helper"
require "capybara/selenium/driver"

# Capybara 3.40.0 (the latest release) resets the session with
# Storage.clearDataForOrigin for the origin "*", and Chrome 158 rejects that
# with "invalid argument: * is not a valid URL", so every system test errored
# in teardown (teamcapybara/capybara#2865, PCORE-523). Clear every cookie, as
# "*" did, and the local storage of the app server's origin, the only origin
# the tests visit. Remove once a Capybara release fixes reset!.
module ClearStorageForAppOrigin
  def execute_cdp(cmd, params = {})
    return super unless cmd == "Storage.clearDataForOrigin" && params[:origin] == "*"

    types = params[:storageTypes].split(",")
    super("Network.clearBrowserCookies") if types.delete("cookies")
    server = Capybara.current_session.server
    super(cmd, params.merge(origin: server.base_url, storageTypes: types.join(","))) if server && types.any?
  end
end
Capybara::Selenium::Driver::ChromeDriver.prepend(ClearStorageForAppOrigin)

class ApplicationSystemTestCase < ActionDispatch::SystemTestCase
  SCREEN_SIZE = [ 1400, 1400 ].freeze

  driven_by :selenium, using: :headless_chrome, screen_size: SCREEN_SIZE do |options|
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
    # Headless Chrome still plays sound: the tone VoiceClipTest records came out
    # of the speakers of whoever ran the suite.
    options.add_argument("--mute-audio")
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
  # The reused Chrome's console log also outlives a test: an earlier test's
  # expected 422 (renaming a channel to a taken name) showed up in the next
  # test's browser_console_errors. Start each test with an empty log.
  # Forgery protection is off in the test environment, but the browser
  # sends real CSRF tokens, so system tests turn it on: a request the
  # app makes without X-CSRF-Token (to /api/v1 too, PCORE-560) fails here.
  #
  # The "Turn on notifications" pop-up (PCORE-601) would cover the page of
  # any test that signs in where the permission is still unasked, which
  # depends on what an earlier test left in the shared Chrome. Every page,
  # in every session, starts with it answered; a test about the pop-up calls
  # show_notifications_prompt before its first visit.
  def before_setup
    super
    @original_forgery_protection = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    browser_console_errors
    answer_notifications_prompt
  end

  def show_notifications_prompt
    remove_notifications_prompt_script
  end

  # A second person's browser (another Chrome, kept for later tests) answers
  # the pop-up too. Its script stays: no test asks for the pop-up there.
  # Its storage is cleared in teardown like the default session's.
  def using_session(name, &block)
    (@used_sessions ||= Set.new) << name.to_sym unless name.to_sym == :default
    super(name) do
      browser = page.driver.browser
      unless name.to_sym == :default || ANSWERED_BROWSERS.include?(browser)
        browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: ANSWER_NOTIFICATIONS_PROMPT)
        ANSWERED_BROWSERS << browser
      end
      block.call
    end
  end

  ANSWER_NOTIFICATIONS_PROMPT = 'try { localStorage.setItem("parletto.notificationsPrompt.dismissed", "1"); } catch {}'
  ANSWERED_BROWSERS = Set.new

  def before_teardown
    super
  ensure
    reset_browser_emulation
    clear_app_storage
    clear_other_sessions_storage
    remove_cable_connects_script
    remove_user_reads_script
    remove_notifications_prompt_script
  end

  def after_teardown
    super
  ensure
    ActionController::Base.allow_forgery_protection = @original_forgery_protection
  end

  # The window, the device and the network a test emulated outlive it in the
  # reused Chrome: after a phone test's resize_to(390, 844), every later
  # "desktop" test ran on the phone layout (no sidebar, Enter a new line) and
  # failed (PCORE-887). Runs after the failure screenshot, before the visit
  # below, which an offline network would fail.
  def reset_browser_emulation
    browser = page.driver.browser
    browser.execute_cdp("Network.enable")
    browser.execute_cdp("Network.emulateNetworkConditions", offline: false, latency: 0,
      downloadThroughput: -1, uploadThroughput: -1)
    browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    page.current_window.resize_to(*SCREEN_SIZE) unless page.current_window.size == SCREEN_SIZE
  end

  # Also deletes the service worker and Cache Storage, so the next test
  # starts with no worker answering its pages from what it kept. Chrome
  # deletes them outright: a page's unregister() only marks a worker that
  # controls the page, and the next test's register() brought it back
  # without activating it again, so its page never got a controller.
  def clear_app_storage
    visit "/robots.txt"
    execute_script("localStorage.clear(); sessionStorage.clear()")
    page.driver.browser.execute_cdp("Storage.clearDataForOrigin",
      origin: Capybara.current_session.server.base_url, storageTypes: "service_workers,cache_storage")
  end

  # A second person's Chrome keeps its storage too: Bo's "/invite_people",
  # left in the composer of a channel whose id the next test reused, came
  # back as a draft in that test's Bo session (PCORE-974).
  def clear_other_sessions_storage
    @used_sessions.to_a.each { |name| using_session(name) { clear_app_storage } }
  end

  # Console errors and failed requests (e.g. a 401) the page logged since the
  # last call. Reading the log clears it. Leaves out the 404 for /favicon.ico:
  # Chrome asks for it on /robots.txt (see clear_app_storage), which has no
  # icon link, and it can land after the next test has started. App pages link
  # their icons under /assets.
  def browser_console_errors
    page.driver.browser.logs.get(:browser)
      .select { |entry| entry.level == "SEVERE" }.map(&:message)
      .reject { |message| message.match?(%r{\A\S+://[^/]+/favicon\.ico - }) }
  end

  # Picks an action from a message's hover bar "More actions" menu.
  # The menu is rendered into <body>, outside the message.
  # Hovers only once the list has stopped scrolling: grouped messages are
  # short rows, and a late scroll left the pointer on another one.
  def choose_message_action(message, action)
    wait_until_still(message)
    message.hover
    within(message) { find("button[aria-label='More actions']").click }
    within("[role='menu'][aria-label='More actions']") do
      find("[role='menuitem']", text: action, exact_text: true).click
    end
  end

  # Opens the channel details from the name in the header, where everything
  # done to the channel is (the header has no menu since PCORE-780), on the
  # given tab
  def open_channel_details(tab = "About")
    find("button[data-channel-details]").click
    within("[data-testid='channel-details']") do
      find("[role='tab']", text: tab, exact_text: true).click
      assert_selector "[role='tab'][aria-selected='true']", text: tab, exact_text: true
    end
  end

  # Waits until the element's box is the same three frames in a row, so a
  # click isn't aimed at where a sliding toast or menu was a moment ago.
  def wait_until_still(element)
    evaluate_async_script(<<~JS, element)
      const [element, done] = arguments;
      let last = "", still = 0;
      const tick = () => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const box = [x, y, width, height].join();
        still = box === last ? still + 1 : 0;
        last = box;
        if (still >= 3) done();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    JS
  end

  # Finds the button of the date divider labelled `label` ("Today",
  # "Yesterday", ...) once it is in the middle of a still message list, so
  # its menu can be opened with a click: in view, inline or floating at the
  # top of its day. The first divider sits at the top
  # of the loaded history: a click scrolls it into view itself, and that
  # scroll can land after the click and close the menu again (SidebarRowMenu
  # closes on any scroll). Reaching the top also loads the older page, which
  # moves the list once more and renders the divider anew (PCORE-831).
  def find_date_divider(label)
    list = find("#messages")
    5.times do
      divider = list.find("[data-date-divider] button", text: label, exact_text: true)
      before = evaluate_script("arguments[0].scrollTop", list)
      # Its day's section: the divider is sticky (PCORE-926), and scrolling
      # one floating at the top into view scrolls up again on every call
      execute_script(
        "arguments[0].closest('[data-date-divider]').parentElement.scrollIntoView({ block: 'center' })", divider
      )
      wait_until_list_still(list)
      # Nothing loaded and the divider was already centered: done
      break if evaluate_script("arguments[0].scrollTop", list) == before
    end
    list.find("[data-date-divider] button", text: label, exact_text: true)
  end

  # Waits until a message list isn't loading an older page, nor about to
  # (its top sentinel is within MessageList's 80px of view, which a busy
  # browser can take several frames to act on), and its scroll position and
  # height are the same three frames in a row
  def wait_until_list_still(list)
    evaluate_async_script(<<~JS, list)
      const [list, done] = arguments;
      let last = "", still = 0;
      const tick = () => {
        const sentinel = list.querySelector("[data-testid='older-messages-sentinel']");
        const loading = /Loading older messages/.test(list.textContent) || (sentinel &&
          sentinel.getBoundingClientRect().bottom >= list.getBoundingClientRect().top - 80);
        const state = [list.scrollTop, list.scrollHeight].join();
        still = !loading && state === last ? still + 1 : 0;
        last = state;
        if (still >= 3) done();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    JS
  end

  # Types into a Trix editor and clicks a button in the same task, before
  # the next frame. Trix applies typing to its document at once but copies
  # it to the form's hidden input when it renders a frame later, so a form
  # that reads the input straight away submits the text from before.
  # Sending real keys and a click races that frame; this always beats it.
  def type_and_click_at_once(editor, text, button)
    execute_script(<<~JS, editor, text, button)
      const [editor, text, button] = arguments;
      editor.dispatchEvent(new InputEvent("beforeinput", {
        inputType: "insertText", data: text, bubbles: true, cancelable: true
      }));
      button.click();
    JS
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

  # The page draws from the cached user and replaces it with its first
  # GET /api/v1/users/current. A setting changed before that lands goes back
  # to the old value on screen (PCORE-983), so runs the block (a visit) and
  # waits for that read. Counted in the page's fetch, not from the resource
  # timing entries: those don't say the method, and a user with no time zone
  # also sends a PATCH to the same URL, which can come back first (PCORE-978).
  def await_user_loaded(&block)
    @user_reads_script ||= page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      window.__userReads = 0;
      const pageFetch = window.fetch;
      window.fetch = function (input, init) {
        const response = pageFetch.apply(this, arguments);
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
        if (method === "GET" && url.pathname === "/api/v1/users/current") {
          // Counted two frames after the body, once the app has drawn the user
          response
            .then((r) => r.clone().text())
            .then(() => requestAnimationFrame(() => requestAnimationFrame(() => { window.__userReads += 1; })))
            .catch(() => {});
        }
        return response;
      };
    JS
    block.call
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("window.__userReads") > 0
    end
  end

  # Live updates, and the catch-up after a reconnect, need the page to be
  # subscribed to NotificationsChannel. ActionCable.server.connections.any?
  # doesn't prove that: the server still lists the connection of the page
  # log_in_as left after the next visit, and lists a subscription before its
  # confirmation is sent. A drop before the page had its confirmation was the
  # page's first connect, not a reconnect, so nothing caught up. Only the page
  # knows, so count its "notifications:connected" events, listening from
  # before the app boots. Runs the block (a visit) and waits for the first.
  def await_cable_subscription(&block)
    count_cable_connects
    block.call
    await_cable_connects(1, "subscribe to NotificationsChannel")
  end

  # Counts the "notifications:connected" events of pages visited from now on
  # in window.__cableConnects, without waiting for any
  def count_cable_connects
    @cable_connects_script ||= page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      window.__cableConnects = 0;
      document.addEventListener("notifications:connected", () => { window.__cableConnects += 1; });
    JS
  end

  # The server drops the cable connections, as when the network goes away,
  # and waits until the page has reconnected and subscribed again. Left
  # alone, ActionCable's monitor reopens on its first poll at least 6 s after
  # the drop (stale threshold 6 s, polled every 6-12 s), 6 to 15 s later,
  # which raced the tests' 15 s waits. The page coming back to the foreground
  # reopens at once, so signal that until it does; the app handles the
  # reconnect the same either way.
  def drop_cable_connections
    connects = evaluate_script("window.__cableConnects")
    ActionCable.server.connections.each { |connection| connection.close(reason: "test", reconnect: true) }
    await_cable_connects(connects + 1, "reconnect") do
      execute_script("document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))")
    end
  end

  private
    def await_cable_connects(count, what)
      deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
      until evaluate_script("window.__cableConnects") >= count
        flunk "The page did not #{what} within #{Capybara.default_max_wait_time}s" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
        yield if block_given?
        sleep 0.25
      end
    end

    def answer_notifications_prompt
      @notifications_prompt_script = page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument",
        source: ANSWER_NOTIFICATIONS_PROMPT)["identifier"]
    end

    def remove_notifications_prompt_script
      return unless @notifications_prompt_script

      page.driver.browser.execute_cdp("Page.removeScriptToEvaluateOnNewDocument", identifier: @notifications_prompt_script)
      @notifications_prompt_script = nil
    end

    def remove_cable_connects_script
      return unless @cable_connects_script

      page.driver.browser.execute_cdp("Page.removeScriptToEvaluateOnNewDocument", identifier: @cable_connects_script)
      @cable_connects_script = nil
    end

    def remove_user_reads_script
      return unless @user_reads_script

      page.driver.browser.execute_cdp("Page.removeScriptToEvaluateOnNewDocument", identifier: @user_reads_script)
      @user_reads_script = nil
    end
end
