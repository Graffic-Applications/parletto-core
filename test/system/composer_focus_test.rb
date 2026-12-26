require "application_system_test_case"

# Opening a channel puts the caret in its composer, so typing
# starts without a click; switching channels from the sidebar or the quick
# switcher does the same. An open thread keeps its reply composer focused,
# and phones and touch screens are left alone (focus would pop the
# keyboard over what is being read).
class ComposerFocusTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  REPLY_COMPOSER = "trix-editor[aria-label='Reply in thread']".freeze
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("composer-focus@example.com", "Composer Focus")
    @organization = create_organization("Composer Focus Org")
    @general = create_channel("focus-general")
    @target = create_channel("focus-target")
    [ @general, @target ].each { |channel| ChannelMembership.find_or_create_by!(user: @user, channel: channel) }
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "the composer has the focus when a channel opens" do
    visit organization_organization_channel_path(@organization, @general)

    assert_selector "#{COMPOSER}:focus"
    page.send_keys("Typed straight away")
    assert_selector COMPOSER, text: "Typed straight away"
  end

  test "clicking a channel in the sidebar focuses its composer" do
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "#{COMPOSER}:focus"
    assert_selector "main", style: { transform: "none" }

    find("nav a[href='#{organization_organization_channel_path(@organization, @target)}']").click

    assert_selector "#{COMPOSER}[aria-label='Message #focus-target']:focus"
    page.send_keys("Hello target")
    assert_selector COMPOSER, text: "Hello target"
  end

  test "Ctrl/Cmd+K from the focused composer opens the quick switcher, and its channel gets the focus" do
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "#{COMPOSER}:focus"

    page.send_keys([ trix_modifier, "k" ])
    find("input[role=combobox]:focus").send_keys("focus-tar", :enter)

    assert_current_path organization_organization_channel_path(@organization, @target)
    assert_selector "#{COMPOSER}[aria-label='Message #focus-target']:focus"
    assert_no_selector "[data-trix-link-popover]"
    page.send_keys("Switched")
    assert_selector COMPOSER, text: "Switched"
  end

  test "with text selected, Ctrl/Cmd+K in the composer is still Trix's link" do
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "#{COMPOSER}:focus"
    page.send_keys("docs")
    select_composer_text("docs")

    page.send_keys([ trix_modifier, "k" ])

    # Trix takes the key: its (hidden) link dialog activates, and the
    # switcher does not open
    assert_selector ".trix-dialog--link[data-trix-active]", visible: :all
    assert_current_path organization_organization_channel_path(@organization, @general)

    # The app's link popover opens with the selection as the link text,
    # ready for the URL
    within "[data-trix-link-popover]" do
      assert_field "Link text", with: "docs"
      assert_selector "input#trix-link-url:focus"
    end
    page.send_keys("example.com")
    click_button "Add Link"

    assert_no_selector "[data-trix-link-popover]"
    assert_selector "#{COMPOSER} a[href='https://example.com']", text: "docs"
  end

  test "an open thread keeps the focus in its reply composer" do
    root = MessageCreationService.create(params: { content: "<div>Thread root</div>" },
      user: @user, channel: @general, organization: @organization)

    visit organization_organization_channel_thread_path(@organization, @general, root_id: root.id)

    assert_selector "#{REPLY_COMPOSER}:focus"
    assert_no_selector "#{COMPOSER}:focus"
  end

  test "on a phone the composer is not focused" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @general)
    assert_selector COMPOSER

    # Long enough for the focus to have happened if it were going to
    sleep 0.5
    assert_no_selector "#{COMPOSER}:focus"
  end

  test "on a phone opening a thread leaves its reply composer unfocused, and a tap focuses it" do
    root = MessageCreationService.create(params: { content: "<div>Phone thread root</div>" },
      user: @user, channel: @general, organization: @organization)
    emulate_phone

    visit organization_organization_channel_thread_path(@organization, @general, root_id: root.id)
    assert_selector REPLY_COMPOSER
    assert_text "Phone thread root"

    # Long enough for the focus to have happened if it were going to
    sleep 0.5
    assert_no_selector "#{REPLY_COMPOSER}:focus"
    assert_no_selector "#{COMPOSER}:focus"

    find(REPLY_COMPOSER).click
    assert_selector "#{REPLY_COMPOSER}:focus"
  end

  # The keyboard stays up for the next message, as in Slack: a tap on the
  # phone send button used to take the focus and close it (PCORE-745)
  test "on a phone tapping Send keeps the focus in the composer" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @general)
    find(COMPOSER).click
    assert_focused COMPOSER

    find(COMPOSER).send_keys("First from the phone")
    finger_tap(find("[data-trix-send-button]"))
    assert_text "First from the phone"
    assert_focused COMPOSER
    wait_for_empty COMPOSER

    # Straight on with the next one, no tap on the composer in between
    find(COMPOSER).send_keys("Second from the phone")
    finger_tap(find("[data-trix-send-button]"))
    assert_text "Second from the phone"
    assert_focused COMPOSER
  end

  test "on a phone tapping Send in a thread keeps the focus in the reply composer" do
    root = MessageCreationService.create(params: { content: "<div>Phone send root</div>" },
      user: @user, channel: @general, organization: @organization)
    emulate_phone
    visit organization_organization_channel_thread_path(@organization, @general, root_id: root.id)
    find(REPLY_COMPOSER).click
    assert_focused REPLY_COMPOSER

    find(REPLY_COMPOSER).send_keys("A reply from the phone")
    finger_tap(find("form:has(#{REPLY_COMPOSER}) [data-trix-send-button]"))
    assert_text "A reply from the phone"
    assert_focused REPLY_COMPOSER
  end

  test "on a wide touch screen (an iPad reports a Mac user agent) opening a thread leaves its composer unfocused" do
    root = MessageCreationService.create(params: { content: "<div>Tablet thread root</div>" },
      user: @user, channel: @general, organization: @organization)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    visit organization_organization_channel_path(@organization, @general)
    assert page.evaluate_script("matchMedia('(pointer: coarse)').matches"), "touch emulation did not make the pointer coarse"
    assert_not page.evaluate_script("matchMedia('(max-width: 768px)').matches")

    visit organization_organization_channel_thread_path(@organization, @general, root_id: root.id)
    assert_selector REPLY_COMPOSER
    sleep 0.5
    assert_no_selector "#{REPLY_COMPOSER}:focus"
  end

  test "on a phone a restored draft does not focus the composer" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @general)
    find(COMPOSER).click
    page.send_keys("Unsent on the phone")
    assert_selector COMPOSER, text: "Unsent on the phone"

    # Reloading flushes the pending save, then restores it
    visit current_path
    assert_selector COMPOSER, text: "Unsent on the phone"

    sleep 0.5
    assert_no_selector "#{COMPOSER}:focus"
  end

  private

  # Select all of the composer's text. Trix renders the last keystrokes a
  # little later and puts the caret back at the end, so the selection is
  # retried until it holds after a pause
  def select_composer_text(text)
    whole = [ 0, text.length ]
    page.document.synchronize do
      page.execute_script(<<~JS, COMPOSER, text)
        const editor = document.querySelector(arguments[0]).editor;
        if (editor.getDocument().toString().trim() === arguments[1]) {
          editor.setSelectedRange([0, arguments[1].length]);
        }
      JS
      sleep 0.2
      range = page.evaluate_script("document.querySelector(arguments[0]).editor.getSelectedRange()", COMPOSER)
      raise Capybara::ExpectationNotMet, "composer selection is #{range.inspect}" unless range == whole
    end
  end

  # Trix reads Cmd on macOS and Ctrl elsewhere; the switcher takes either
  def trix_modifier
    page.evaluate_script("/Mac|^iP/.test(navigator.platform)") ? :command : :control
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  # The page's focus, whether or not the test window has the OS focus
  # (:focus only matches in a focused window)
  def assert_focused(selector)
    element = find(selector)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("document.activeElement === arguments[0]", element)
    end
  rescue Timeout::Error
    flunk "expected #{selector} to have the focus, not #{evaluate_script('document.activeElement?.outerHTML.slice(0, 120)')}"
  end

  # The send has finished and cleared the composer
  def wait_for_empty(selector)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("arguments[0].editor.getDocument().toString()", find(selector)) == "\n"
    end
  end

  # A real touch (CDP), so the browser moves the focus as a finger would
  def finger_tap(element)
    x, y = evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()", element)
    cdp("Input.dispatchTouchEvent", type: "touchStart", touchPoints: [ { x: x, y: y } ])
    cdp("Input.dispatchTouchEvent", type: "touchEnd", touchPoints: [])
  end
end
