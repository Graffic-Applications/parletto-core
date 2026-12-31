require "application_system_test_case"

# PCORE-618: on Android the attach button opened the Files app. On a touch
# screen it now opens a menu: Photos & videos (the Android Photo Picker),
# Camera and File. A picked GIF is sent as it is, so it keeps animating.
# PCORE-913: with a mouse it opens Slack's "+" menu (Upload from your
# computer, the recorders), and both menus end with Create: Poll, Remind me,
# Document. PCORE-941: Cmd/Ctrl+U in a composer opens the same chooser.
class ComposerAttachMenuTest < ApplicationSystemTestCase
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36".freeze
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  ATTACH = "trix-toolbar .trix-button--icon-attach".freeze
  MENU = "[role='menu'][aria-label='Attach']".freeze
  REPLY_COMPOSER = "trix-editor[aria-label='Reply in thread']".freeze

  def setup
    @created_objects = []
    @user = create_user("attach-menu@example.com", "Attach Menu")
    @organization = create_organization("Attach Menu Org")
    @channel = create_channel("attach-menu")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
  end

  test "on a touch screen a GIF picked from Photos & videos is sent as it is" do
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    open_channel
    assert evaluate_script("matchMedia('(pointer: coarse)').matches")

    find(ATTACH).click
    within(MENU) do
      # Record video clip (PCORE-893) has no room in a phone's toolbar
      assert_equal [ "Photos & videos", "Camera", "Record video clip", "File", "Poll", "Remind me", "Document" ],
        all("[role='menuitem']").map(&:text)
      find("[role='menuitem']", text: "Photos & videos").click
    end
    assert_no_selector MENU

    media = find("input[data-attach-input='media']", visible: false)
    assert_equal "image/*,video/*", media[:accept]
    media.attach_file(file_fixture("tiny.gif"), make_visible: true)

    assert_selector "#{COMPOSER} figure.attachment--preview[data-trix-attachment*='data-trix-blob-id']"
    find(COMPOSER).send_keys(:enter)
    assert_no_selector "#{COMPOSER} figure"
    message = nil
    wait_until { (message = @channel.messages.order(:id).last) && message.content.embeds.any? }
    blob = message.content.embeds.sole.blob
    assert_equal "image/gif", blob.content_type
    assert_equal file_fixture("tiny.gif").binread, blob.download
  end

  test "with a mouse the attach button opens the menu, and Poll the poll dialog" do
    open_channel
    assert_not evaluate_script("matchMedia('(pointer: coarse)').matches")

    find(ATTACH).click
    within(MENU) do
      assert_equal [ "Upload from your computer", "Record voice clip", "Record video clip", "Poll", "Remind me", "Document" ],
        all("[role='menuitem']").map(&:text)
      assert_selector "[role='group']", text: "Create"
    end
    # No file dialog of Trix's own
    assert_no_selector "body > input[type='file']", visible: false

    # Keyboard: the first item has focus, arrows move, Escape goes back to the editor
    assert_equal "Upload from your computer", evaluate_script("document.activeElement.textContent")
    page.driver.browser.action.send_keys(:arrow_down).perform
    assert_equal "Record voice clip", evaluate_script("document.activeElement.textContent")
    page.driver.browser.action.send_keys(:escape).perform
    assert_no_selector MENU
    assert evaluate_script("document.activeElement.matches(#{COMPOSER.to_json})")

    find(ATTACH).click
    within(MENU) { find("[role='menuitem']", text: "Poll").click }
    assert_no_selector MENU
    assert_selector "[role='dialog']", text: "Create a poll"
  end

  test "Document makes a new document in the channel's Docs tab" do
    open_channel

    find(ATTACH).click
    within(MENU) { find("[role='menuitem']", text: "Document").click }

    assert_selector "#document-title-#{wait_for_document.id}"
    assert_equal "Untitled", @channel.documents.sole.title
    assert_current_path(/tab=docs/)
  end

  test "Upload from your computer attaches the picked file" do
    open_channel

    find(ATTACH).click
    within(MENU) { find("[role='menuitem']", text: "Upload from your computer").click }
    assert_no_selector MENU
    find("input[data-attach-input='upload']", visible: false)
      .attach_file(file_fixture("tiny.gif"), make_visible: true)

    assert_selector "#{COMPOSER} figure.attachment--preview[data-trix-attachment*='data-trix-blob-id']"
  end

  test "Ctrl+U opens the file chooser and the picked file is sent; Ctrl+Shift+U still adds a link" do
    open_channel
    record_file_chooser
    composer = find(COMPOSER)
    composer.click

    composer.send_keys([ :control, "u" ])
    assert_equal [ "file" ], opened_choosers
    assert_no_selector MENU
    assert_no_selector "[data-trix-link-popover]"
    find("input[data-attach-input='file']", visible: false)
      .attach_file(file_fixture("tiny.gif"), make_visible: true)
    assert_selector "#{COMPOSER} figure.attachment--preview[data-trix-attachment*='data-trix-blob-id']"

    composer.send_keys([ :control, :shift, "u" ])
    assert_selector "[data-trix-link-popover]"
    assert_equal [ "file" ], opened_choosers
  end

  test "Ctrl+U in the thread composer opens its own chooser" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Thread root</div>")
    visit organization_organization_channel_thread_path(@organization, @channel, root)
    composer = find("#{REPLY_COMPOSER}:focus")
    record_file_chooser

    composer.send_keys([ :control, "u" ])
    assert_equal [ "file" ], opened_choosers
    thread_composer = composer.find(:xpath, "ancestor::*[.//input[@data-attach-input='file']][1]")
    thread_composer.find("input[data-attach-input='file']", visible: false)
      .attach_file(file_fixture("tiny.gif"), make_visible: true)
    assert_selector "#{REPLY_COMPOSER} figure.attachment--preview[data-trix-attachment*='data-trix-blob-id']"
    assert_no_selector "#{COMPOSER} figure"
  end

  test "on a 390px phone the menu fits on screen and Remind me opens its dialog" do
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    open_channel

    find(ATTACH).click
    assert_selector MENU, text: "Remind me"
    rect = evaluate_script(<<~JS)
      (() => {
        const r = document.querySelector(#{MENU.to_json}).getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      })()
    JS
    assert_operator rect["top"], :>=, 0
    assert_operator rect["left"], :>=, 0
    assert_operator rect["right"], :<=, 390

    within(MENU) { find("[role='menuitem']", text: "Remind me").click }
    assert_no_selector MENU
    assert_selector "[role='dialog']", text: "Remind me to"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    # A touch screen doesn't focus the composer on open (PCORE-682)
    assert_selector COMPOSER
    assert_selector "main", style: { transform: "none" }
  end

  # Records which chooser opens, in place of the browser's file dialog
  def record_file_chooser
    execute_script(<<~JS)
      window.__openedChoosers = [];
      HTMLInputElement.prototype.click = function () {
        if (this.type === "file") window.__openedChoosers.push(this.dataset.attachInput);
      };
    JS
  end

  def opened_choosers
    choosers = []
    wait_until { (choosers = evaluate_script("window.__openedChoosers")).any? }
    choosers
  end

  def wait_for_document
    document = nil
    wait_until { (document = @channel.documents.first) }
    document
  end

  def wait_until(timeout: 10)
    deadline = Time.current + timeout
    until yield
      flunk "timed out waiting" if Time.current > deadline
      sleep 0.1
    end
  end
end
