require "application_system_test_case"

# On a phone, a long press on a message opens the message options sheet,
# Slack's action sheet: quick reactions, Reply in thread, Copy text and
# link, Pin, and Edit/Delete for the author only, as on the desktop hover
# toolbar. A scroll, a link or a desktop mouse press doesn't open it
# (PCORE-694). Real touches go through CDP Input.dispatchTouchEvent on an
# emulated 390px iPhone.
class MessageLongPressSheetTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390
  SHEET = "[role='dialog'][aria-modal='true']".freeze
  PREVIEW = "[data-testid='message-sheet-preview']".freeze
  EDIT_BAR = "[data-testid='composer-edit-bar']".freeze

  def setup
    @created_objects = []
    @user = create_user("long-press-sheet@example.com", "Long Press Sheet")
    @other = create_user("long-press-other@example.com", "Other Person")
    @organization = create_organization("Long Press Sheet Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("long-press-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @theirs = Message.create!(user: @other, channel: @channel,
                              content: "<div>Their words <a href=\"https://example.com/\">a link</a></div>")
    @mine = Message.create!(user: @user, channel: @channel, content: "<div>My own words here</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "a long press on your own message opens the sheet with every action, and a reaction lands" do
    open_channel_on_phone

    open_sheet(text_of(@mine))
    sheet = find(SHEET)
    sheet.assert_selector PREVIEW, text: "My own words here"
    %w[👍 ❤️ 😂].each { |emoji| sheet.assert_selector "button[aria-label='React with #{emoji}']" }
    sheet.assert_selector "button[aria-label='More reactions']"
    [ "Reply in thread", "Copy text", "Copy link", "Pin to channel", "Edit message", "Delete message" ].each do |label|
      sheet.assert_selector "button", text: label
    end
    assert_equal "hidden", evaluate_script("document.body.style.overflow")
    save_screenshot_if_requested("long-press-sheet-own")

    tap(sheet.find("button[aria-label='React with 👍']"))
    assert_no_selector SHEET
    within(message_selector(@mine)) { assert_selector "button[title='Long Press Sheet']", text: "1" }
    assert_equal "", evaluate_script("document.body.style.overflow")
  end

  # Settings → Appearance → Quick reactions → My own (PCORE-866): the
  # chosen emoji lead the sheet's row, recent and the fixed three after
  test "the quick reactions the user chose come first on the sheet" do
    @user.update!(quick_reactions: %w[👀 🎉], recent_emoji: %w[🚀])
    open_channel_on_phone

    open_sheet(text_of(@theirs))
    labels = find(SHEET).all("button[aria-label^='React with ']", count: 6).map { |button| button["aria-label"] }
    assert_equal [ "React with 👀", "React with 🎉", "React with 🚀", "React with 👍", "React with ❤️", "React with 😂" ], labels
    save_screenshot_if_requested("long-press-sheet-quick-reactions")
  end

  # The sheet covers the pressed message, so, as in Slack, its header
  # says which one it is: the author and the first line, on one line
  # (PCORE-747)
  test "the sheet's header shows the pressed message's author and first line" do
    long = Message.create!(user: @other, channel: @channel,
                           content: "<div>#{'A long first line that runs past the edge of a phone ' * 3}<br>Second line</div>")
    open_channel_on_phone
    assert_text "A long first line"

    open_sheet(text_of(long))
    sheet = find(SHEET)
    title_id, preview_id = sheet["aria-labelledby"].split(" ")
    # "Message options:" is there for screen readers only
    assert_equal "Message options:\nOther Person", find(id: title_id).text
    preview = sheet.find(PREVIEW)
    assert_equal preview_id, preview[:id]
    assert_match(/\AA long first line/, preview.text)
    sheet.assert_no_text "Second line"
    # One line, cut with an ellipsis, inside the 390px screen
    assert evaluate_script("arguments[0].scrollWidth > arguments[0].clientWidth", preview.native)
    assert_operator evaluate_script("arguments[0].getBoundingClientRect().right", preview.native), :<=, WIDTH
    assert_operator evaluate_script("arguments[0].getBoundingClientRect().height", preview.native), :<, 30
    save_screenshot_if_requested("long-press-sheet-preview")

    page.driver.browser.action.send_keys(:escape).perform
    assert_no_selector SHEET
    open_sheet(text_of(@theirs))
    find(SHEET).assert_selector PREVIEW, text: "Their words a link"
  end

  test "someone else's message has no Edit or Delete, and Pin pins it" do
    open_channel_on_phone

    open_sheet(text_of(@theirs))
    sheet = find(SHEET)
    sheet.assert_selector "button", text: "Reply in thread"
    sheet.assert_no_selector "button", text: "Edit message"
    sheet.assert_no_selector "button", text: "Delete message"
    save_screenshot_if_requested("long-press-sheet-theirs")

    tap(sheet.find("button", text: "Pin to channel"))
    assert_no_selector SHEET
    within(message_selector(@theirs)) { assert_selector "[data-testid='pinned-marker']", text: "Pinned by Long Press Sheet" }
  end

  test "Reply in thread opens the thread" do
    open_channel_on_phone

    open_sheet(text_of(@theirs))
    tap(find(SHEET).find("button", text: "Reply in thread"))
    assert_current_path(%r{/threads/#{@theirs.id}})
  end

  # Slack's: Edit loads the message into the composer under an "Editing
  # message ×" bar, not a dialog over the channel, and the send button
  # saves it. The draft that was there comes back after (PCORE-764).
  test "Edit loads the message into the composer, and Save updates it and brings the draft back" do
    open_channel_on_phone
    composer.click
    composer.send_keys("Half a thought")
    assert_editor_text "Half a thought"

    open_sheet(text_of(@mine))
    tap(find(SHEET).find("button", text: "Edit message"))
    assert_no_selector "[role='dialog']"
    assert_selector EDIT_BAR, text: "Editing message"
    assert_editor_text "My own words here"
    assert_caret_at_end
    composer.send_keys(", edited")
    save_screenshot_if_requested("composer-edit")

    tap(find("[data-trix-send-button][aria-label='Save']"))
    within(message_selector(@mine)) { assert_text "My own words here, edited" }
    assert_no_selector EDIT_BAR
    assert_includes @mine.reload.content.to_s, "My own words here, edited"
    assert_editor_text "Half a thought"
    assert_selector "[data-trix-send-button][aria-label='Send message']"
    # The edit was never saved as the draft
    assert_equal "Half a thought", composer_draft_text
  end

  test "× on the Editing message bar leaves the message as it was and the composer empty" do
    open_channel_on_phone

    open_sheet(text_of(@mine))
    tap(find(SHEET).find("button", text: "Edit message"))
    assert_editor_text "My own words here"
    composer.send_keys(" and more")

    tap(find("#{EDIT_BAR} button[aria-label='Cancel editing']"))
    assert_no_selector EDIT_BAR
    assert_editor_text ""
    within(message_selector(@mine)) { assert_no_text "and more" }
    assert_equal "<div>My own words here</div>", @mine.reload.content.body.to_html.strip
  end

  test "Edit on a reply in a thread loads it into the thread's composer" do
    reply = Message.create!(user: @user, channel: @channel, thread_root: @theirs, content: "<div>A reply of mine</div>")
    open_channel_on_phone
    visit organization_organization_channel_thread_path(@organization, @channel, @theirs)
    assert_text "A reply of mine"
    reply_composer = find("trix-editor[aria-label='Reply in thread']")

    open_sheet(text_of(reply))
    tap(find(SHEET).find("button", text: "Edit message"))
    assert_selector EDIT_BAR, text: "Editing message"
    assert_editor_text "A reply of mine", reply_composer
    reply_composer.send_keys(", fixed")

    tap(find("[data-trix-send-button][aria-label='Save']"))
    within(message_selector(reply)) { assert_text "A reply of mine, fixed" }
    assert_no_selector EDIT_BAR
    assert_editor_text "", reply_composer
  end

  # Slack's: the thread opens ready to type, keyboard up. The tap focuses
  # a stand-in at once (iOS raises the keyboard only inside the gesture),
  # and the thread's reply composer takes the focus over (PCORE-746)
  test "Reply in thread opens the thread with its reply composer focused" do
    open_channel_on_phone

    open_sheet(text_of(@theirs))
    tap(find(SHEET).find("button", text: "Reply in thread"))
    assert_current_path(%r{/threads/#{@theirs.id}})
    reply_composer = find("trix-editor[aria-label='Reply in thread']")

    # Trix takes the focus a moment after the thread mounts
    page.document.synchronize do
      raise Capybara::ExpectationNotMet, "reply composer not focused" unless page.active_element == reply_composer
    end
    assert_no_selector "input[data-thread-reply-focus]", visible: :all
    page.send_keys("Typed straight away")
    assert_selector "trix-editor[aria-label='Reply in thread']", text: "Typed straight away"
  end

  test "Escape and the backdrop close the sheet" do
    open_channel_on_phone

    open_sheet(text_of(@mine))
    page.driver.browser.action.send_keys(:escape).perform
    assert_no_selector SHEET

    open_sheet(text_of(@mine)) # also past the guard against the opening press's click
    tap_at(WIDTH / 2, 40) # the backdrop, above the sheet
    assert_no_selector SHEET
  end

  test "a scroll gesture or a long press on a link doesn't open the sheet" do
    open_channel_on_phone

    x, y = text_of(@mine)
    touch("touchStart", x, y)
    touch("touchMove", x, y - 60)
    sleep 0.8
    touch("touchEnd", x, y - 60)
    assert_no_selector SHEET, wait: 0.5

    long_press(center_of("#{message_selector(@theirs)} a[href]"))
    assert_no_selector SHEET, wait: 0.5
  end

  test "a long mouse press on the desktop layout opens nothing" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "My own words here"

    target = find("#{message_selector(@mine)} .prose")
    page.driver.browser.action.click_and_hold(target.native).perform
    sleep 0.8
    page.driver.browser.action.release.perform
    assert_no_selector SHEET, visible: :all, wait: 0.5
    assert_equal "", evaluate_script("document.body.style.overflow")
  end

  # A phone has no hover Copy button on a code block; the sheet has "Copy
  # code", straight away for one block, as a list for several (PCORE-908)
  test "Copy code copies a code block on a phone" do
    cdp("Browser.grantPermissions", permissions: %w[clipboardReadWrite clipboardSanitizedWrite])
    one = Message.create!(user: @other, channel: @channel, content: "<div>One block</div><pre>make test</pre>")
    two = Message.create!(user: @other, channel: @channel,
                          content: "<div>Two blocks</div><pre>SELECT 1;</pre><pre>puts 1\nputs 2</pre>")
    open_channel_on_phone
    assert_text "Two blocks"
    assert_no_selector "[data-code-block-copy] button", visible: true

    open_sheet(text_of(one))
    sheet = find(SHEET)
    sheet.assert_selector "button", text: "Copy text"
    tap(sheet.find("button", text: "Copy code"))
    assert_text "Code copied"
    assert_no_selector SHEET
    assert_equal "make test", clipboard_text

    open_sheet(text_of(two))
    sheet = find(SHEET)
    tap(sheet.find("button", text: "Copy code"))
    sheet.assert_selector "[role='group'][aria-label='Copy code'] button", count: 2
    save_screenshot_if_requested("long-press-sheet-copy-code")
    tap(sheet.find("[role='group'][aria-label='Copy code'] button", text: "puts 1"))
    assert_no_selector SHEET
    assert_equal "puts 1\nputs 2", clipboard_text
  ensure
    cdp("Browser.resetPermissions")
  end

  private

  def clipboard_text
    page.evaluate_async_script("navigator.clipboard.readText().then(arguments[0])")
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_channel_on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "My own words here"
    assert_text "Their words"
  end

  def message_selector(message)
    "article[data-message-id='#{message.id}']"
  end

  # A point on the message's first line of text, clear of any link
  def text_of(message)
    settled_point do
      evaluate_script(<<~JS)
        (() => {
          const prose = document.querySelector("#{message_selector(message)} .prose");
          const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode();
          while (node && node.textContent.trim() === "") node = walker.nextNode();
          const range = document.createRange();
          range.setStart(node, 0);
          range.setEnd(node, 2);
          const rect = range.getBoundingClientRect();
          return [rect.left + rect.width / 2, rect.top + rect.height / 2];
        })()
      JS
    end
  end

  def center_of(selector)
    settled_point do
      evaluate_script(<<~JS)
        (() => {
          const rect = document.querySelector("#{selector}").getBoundingClientRect();
          return [rect.left + rect.width / 2, rect.top + rect.height / 2];
        })()
      JS
    end
  end

  # The point once the page holds still. On a phone the channel or thread
  # slides in from the right, and its text shows before the slide ends: a
  # point measured mid-slide is off to the right by the time the finger
  # lands, on the link (which keeps the browser's own long press) or past
  # the text, and no sheet opens (PCORE-862). Waits for main's computed
  # transform, as a Capybara style: wait can miss it, and then for two
  # reads of the point that agree.
  def settled_point
    previous = nil
    Timeout.timeout(Capybara.default_max_wait_time) do
      loop do
        at_rest = evaluate_script("getComputedStyle(document.querySelector('main')).transform") == "none"
        current = at_rest ? yield : nil
        return current if current && current == previous

        previous = current
        sleep 0.1
      end
    end
  end

  def touch(type, x, y)
    points = type == "touchEnd" ? [] : [ { x: x, y: y } ]
    cdp("Input.dispatchTouchEvent", type: type, touchPoints: points)
  end

  def long_press((x, y))
    touch("touchStart", x, y)
    sleep 0.7 # past useLongPress's 500ms
    touch("touchEnd", x, y)
  end

  # A finger tap, as a mouse click right after a long press is swallowed
  # Scrolled into view first, as a person scrolls the sheet to an item
  # below its fold (Edit and Delete, since Follow thread, PCORE-858)
  def tap(element)
    execute_script("arguments[0].scrollIntoView({ block: 'nearest' })", element)
    tap_at(*evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()", element))
  end

  # Long-press, then wait for the sheet to finish sliding up, so taps land
  # where its buttons end up. The finger stays down until the sheet is
  # there: under load useLongPress's 500ms timer can run late, and a lift
  # before it does makes the press a tap.
  def open_sheet((x, y))
    touch("touchStart", x, y)
    begin
      sheet = find("#{SHEET}[style*='translateY(0']")
    ensure
      touch("touchEnd", x, y)
    end
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("arguments[0].getAnimations().length", sheet).zero?
    end
  end

  def tap_at(x, y)
    touch("touchStart", x, y)
    touch("touchEnd", x, y)
  end

  def composer
    find("trix-editor[input='message_content_#{@channel.id}']")
  end

  def editor_text(editor)
    evaluate_script("arguments[0].editor.getDocument().toString().trim()", editor)
  end

  # The editor's own document, waiting for it to load
  def assert_editor_text(expected, editor = composer)
    page.document.synchronize do
      actual = editor_text(editor)
      raise Capybara::ExpectationNotMet, "composer has #{actual.inspect}, not #{expected.inspect}" unless actual == expected
    end
  end

  def composer_draft_text
    evaluate_script(<<~JS)
      (() => {
        const key = Object.keys(localStorage).find((k) => k.endsWith(":channel:#{@channel.id}"));
        const raw = key && localStorage.getItem(key);
        if (!raw) return null;
        const html = JSON.parse(raw).html;
        const div = document.createElement("div");
        div.innerHTML = html;
        return div.textContent.trim();
      })()
    JS
  end

  def assert_caret_at_end
    page.document.synchronize do
      at_end = evaluate_script(<<~JS, composer)
        (() => {
          const editor = arguments[0];
          const end = editor.editor.getDocument().toString().length - 1;
          return document.activeElement === editor && editor.editor.getSelectedRange()[0] === end;
        })()
      JS
      raise Capybara::ExpectationNotMet, "caret not at the end of the composer" unless at_end
    end
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
