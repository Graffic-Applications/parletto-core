require "application_system_test_case"

# Slack's "paste and match style" (PCORE-952): Ctrl/Cmd+Shift+V pastes the
# clipboard's text only, while Cmd/Ctrl+V keeps the copied link and bold.
class ComposerPlainTextPasteTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  RICH_HTML = '<b>Bold</b> and <a href="https://example.com/doc">a link</a><br>next line'.freeze
  RICH_TEXT = "Bold and a link\nnext line".freeze

  def setup
    @created_objects = []
    @user = create_user("plain-paste@example.com", "Plain Paste")
    @organization = create_organization("Plain Paste Org")
    @channel = create_channel("paste-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    page.driver.browser.execute_cdp("Browser.resetPermissions")
    log_in_as(@user)
  end

  def teardown
    page.driver.browser.execute_cdp("Browser.resetPermissions")
    super
  end

  test "Cmd+Shift+V pastes the clipboard as plain text" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")
    copy_rich_text

    composer.send_keys([ :command, :shift, "v" ])
    assert_document_text composer, "#{RICH_TEXT}\n"
    composer.send_keys(:enter)

    assert_sent_plain
  end

  test "Ctrl+Shift+V pastes plain text where the browser pastes it, Ctrl+V keeps the formatting" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")
    copy_rich_text

    # Chrome's own paste as plain text, as on Windows and Linux
    native_key("V", modifiers: CTRL | SHIFT, command: "pasteAndMatchStyle")
    assert_document_text composer, "#{RICH_TEXT}\n"
    composer.send_keys(:enter)
    assert_sent_plain

    native_key("v", modifiers: CTRL, command: "paste")
    assert_selector "#{COMPOSER} strong", text: "Bold"
    composer.send_keys(:enter)
    assert_selector "[data-message-id] strong", text: "Bold"
    assert_selector "[data-message-id] a[href='https://example.com/doc']", text: "a link"
  end

  private

  CTRL = 2
  SHIFT = 8

  def copy_rich_text
    page.driver.browser.execute_cdp("Browser.grantPermissions", origin: page.server_url,
                                    permissions: %w[clipboardReadWrite clipboardSanitizedWrite])
    result = evaluate_async_script(<<~JS, RICH_HTML, RICH_TEXT)
      const [html, text, done] = arguments;
      navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      })]).then(() => done(true), (error) => done(String(error)));
    JS
    assert_equal true, result
  end

  # A key with the editing command the browser runs for it (CDP's `commands`;
  # without it a Mac's headless Chrome pastes nothing)
  def native_key(key, modifiers:, command:)
    base = { key: key, code: "KeyV", windowsVirtualKeyCode: 86, modifiers: modifiers }
    page.driver.browser.execute_cdp("Input.dispatchKeyEvent", **base, type: "rawKeyDown", commands: [ command ])
    page.driver.browser.execute_cdp("Input.dispatchKeyEvent", **base, type: "keyUp")
  end

  def assert_sent_plain
    within("[data-message-id]", text: "next line") do
      assert_no_selector "strong", text: "Bold"
      assert_no_selector "a[href='https://example.com/doc']"
    end
    html = Message.last.content.body.to_html
    assert_includes html, "Bold and a link<br>next line"
    assert_not_includes html, "<strong>"
  end

  def assert_document_text(composer, expected)
    page.document.synchronize do
      actual = evaluate_script("arguments[0].editor.getDocument().toString()", composer)
      raise Capybara::ExpectationNotMet, "composer has #{actual.inspect}" unless actual == expected
    end
  end
end
