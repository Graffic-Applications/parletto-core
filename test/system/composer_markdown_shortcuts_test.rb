require "application_system_test_case"

# Typing "```", "1. ", "* " or "- " at the start of a line turns it into a code
# block, numbered list or bulleted list (PCORE-584), "> " into a quote
# (PCORE-641), and one undo brings back the typed characters. Anywhere else on a line they stay plain text.
# A second Shift+Enter or Backspace on an empty line leaves a quote, code
# block or list (PCORE-832).
class ComposerMarkdownShortcutsTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  REPLY_COMPOSER = "trix-editor[aria-label='Reply in thread']".freeze
  # Not an iPhone: under that user agent Trix renders each Enter at once for
  # iOS dictation, and desktop Chrome then adds a second line of its own
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36".freeze

  def setup
    @created_objects = []
    @user = create_user("markdown-shortcuts@example.com", "Markdown Shortcuts")
    @organization = create_organization("Markdown Shortcuts Org")
    @channel = create_channel("markdown-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
  end

  test "each shortcut at the start of a line formats it, mid-line they stay text" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("1. first")
    assert_blocks composer, [ [ "first", %w[numberList number] ] ]

    clear(composer)
    composer.send_keys("* starred")
    assert_blocks composer, [ [ "starred", %w[bulletList bullet] ] ]

    clear(composer)
    composer.send_keys("- dashed")
    assert_blocks composer, [ [ "dashed", %w[bulletList bullet] ] ]

    clear(composer)
    composer.send_keys("> quoted")
    assert_blocks composer, [ [ "quoted", %w[quote] ] ]

    clear(composer)
    composer.send_keys("```puts 1")
    assert_blocks composer, [ [ "puts 1", %w[code] ] ]

    # Only the line the marker starts becomes the list
    clear(composer)
    composer.send_keys("plain", [ :shift, :enter ])
    assert_blocks composer, [ [ "plain\n", [] ] ]
    composer.send_keys("- item")
    assert_blocks composer, [ [ "plain", [] ], [ "item", %w[bulletList bullet] ] ]

    clear(composer)
    composer.send_keys("see 1. and a * b - c ``` d > e")
    assert_blocks composer, [ [ "see 1. and a * b - c ``` d > e", [] ] ]
  end

  test "undo right after the conversion restores the typed marker" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    { "1. " => %w[numberList number], "* " => %w[bulletList bullet], "```" => %w[code], "> " => %w[quote] }.each do |marker, attributes|
      clear(composer)
      composer.send_keys(marker)
      assert_blocks composer, [ [ "", attributes ] ]

      composer.send_keys([ trix_modifier, "z" ])
      assert_blocks composer, [ [ marker, [] ] ]

      # Typing on leaves the restored marker as text
      composer.send_keys("x")
      assert_blocks composer, [ [ "#{marker}x", [] ] ]
    end
  end

  test "the thread composer formats too, and the list is sent" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Thread root</div>")
    visit organization_organization_channel_thread_path(@organization, @channel, root)
    composer = find("#{REPLY_COMPOSER}:focus")

    composer.send_keys("1. one")
    assert_blocks composer, [ [ "one", %w[numberList number] ] ]
    composer.send_keys([ :shift, :enter ], "two")
    assert_blocks composer, [ [ "one", %w[numberList number] ], [ "two", %w[numberList number] ] ]
    composer.send_keys(:enter)

    within("[data-message-id]:not([data-message-id='#{root.id}'])") do
      assert_selector "ol li", text: "one"
      assert_selector "ol li", text: "two"
    end
  end

  # The composer's toolbar has no quote button (removeUnwantedButtons), so
  # the bar on the left is what shows the line is now a quote.
  test "a quote shortcut shows a quote bar and is sent as a blockquote" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("> hi")
    assert_blocks composer, [ [ "hi", %w[quote] ] ]
    assert_quote_bar composer.find("blockquote", text: "hi")
    composer.send_keys(:enter)

    message = find("[data-message-id] blockquote", text: "hi")
    assert_quote_bar message
    assert_no_text "> hi"
    assert_blocks composer, [ [ "", [] ] ]
  end

  # PCORE-832, as in Slack: a new line (Shift+Enter, a phone's Enter) or
  # Backspace on an empty line of a quote or code block leaves the block.
  # Enter on a computer always sends.
  test "a second Shift+Enter leaves the quote and the rest is sent as plain text" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    type_quote(composer, "hello")
    composer.send_keys([ :shift, :enter ])
    assert_blocks composer, [ [ "hello\n", %w[quote] ] ]
    composer.send_keys([ :shift, :enter ])
    assert_blocks composer, [ [ "hello", %w[quote] ], [ "", [] ] ]
    assert_plain_caret composer, 6
    composer.send_keys("world")
    assert_blocks composer, [ [ "hello", %w[quote] ], [ "world", [] ] ]
    composer.send_keys(:enter)

    message = find("[data-message-id]", text: "world")
    assert message.has_css?("blockquote", exact_text: "hello")
    assert message.has_no_css?("blockquote", text: "world")
    assert_blocks composer, [ [ "", [] ] ]
  end

  test "Enter on an empty quoted line sends the quote" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    type_quote(composer, "hello")
    composer.send_keys([ :shift, :enter ])
    assert_blocks composer, [ [ "hello\n", %w[quote] ] ]
    composer.send_keys(:enter)

    message = find("[data-message-id] blockquote", exact_text: "hello")
    assert_quote_bar message
    assert_blocks composer, [ [ "", [] ] ]
    assert_equal 1, Message.where(channel: @channel).count
    # The empty quoted line is trimmed like any trailing blank line
    assert_equal "<blockquote>hello</blockquote>", Message.last.content.body.to_html.strip
  end

  test "Backspace on an empty quoted line takes only that line out of the quote" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    type_quote(composer, "hello")
    composer.send_keys([ :shift, :enter ])
    assert_blocks composer, [ [ "hello\n", %w[quote] ] ]
    composer.send_keys(:backspace)
    assert_blocks composer, [ [ "hello", %w[quote] ], [ "", [] ] ]
    assert_plain_caret composer, 6
    composer.send_keys("world")
    assert_blocks composer, [ [ "hello", %w[quote] ], [ "world", [] ] ]
  end

  test "code blocks and lists end the same way" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("```puts 1")
    assert_blocks composer, [ [ "puts 1", %w[code] ] ]
    composer.send_keys([ :shift, :enter ])
    assert_blocks composer, [ [ "puts 1\n", %w[code] ] ]
    composer.send_keys([ :shift, :enter ])
    assert_blocks composer, [ [ "puts 1", %w[code] ], [ "", [] ] ]
    composer.send_keys("done")
    assert_blocks composer, [ [ "puts 1", %w[code] ], [ "done", [] ] ]

    clear(composer)
    composer.send_keys("```puts 1")
    assert_blocks composer, [ [ "puts 1", %w[code] ] ]
    composer.send_keys([ :shift, :enter ])
    assert_blocks composer, [ [ "puts 1\n", %w[code] ] ]
    composer.send_keys(:backspace, "done")
    assert_blocks composer, [ [ "puts 1", %w[code] ], [ "done", [] ] ]

    clear(composer)
    composer.send_keys("- one")
    assert_blocks composer, [ [ "one", %w[bulletList bullet] ] ]
    composer.send_keys([ :shift, :enter ])
    assert_blocks composer, [ [ "one", %w[bulletList bullet] ], [ "", %w[bulletList bullet] ] ]
    composer.send_keys([ :shift, :enter ], "after")
    assert_blocks composer, [ [ "one", %w[bulletList bullet] ], [ "after", [] ] ]

    clear(composer)
    composer.send_keys("- one")
    assert_blocks composer, [ [ "one", %w[bulletList bullet] ] ]
    composer.send_keys([ :shift, :enter ])
    assert_blocks composer, [ [ "one", %w[bulletList bullet] ], [ "", %w[bulletList bullet] ] ]
    composer.send_keys(:backspace, "after")
    assert_blocks composer, [ [ "one", %w[bulletList bullet] ], [ "after", [] ] ]
  end

  # On a phone Enter isn't Send but Trix's own Return, which already leaves a
  # quote on an empty line, like Shift+Enter on a computer; Backspace comes
  # as beforeinput
  test "on a phone a second Enter leaves the quote and Backspace unquotes an empty line" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    composer = find(COMPOSER)
    composer.click

    type_quote(composer, "hello")
    composer.send_keys(:enter)
    assert_blocks composer, [ [ "hello\n", %w[quote] ] ]
    assert_caret composer, 6
    composer.send_keys(:enter)
    assert_blocks composer, [ [ "hello", %w[quote] ], [ "", [] ] ]
    assert_plain_caret composer, 6

    clear(composer)
    type_quote(composer, "hello")
    composer.send_keys(:enter)
    assert_blocks composer, [ [ "hello\n", %w[quote] ] ]
    assert_caret composer, 6
    composer.send_keys(:backspace, "world")
    assert_blocks composer, [ [ "hello", %w[quote] ], [ "world", [] ] ]
  end

  private

  # In its own send_keys: with the line break in the same change, the caret's
  # line is the new empty one, so "> " is never seen
  def type_quote(composer, text)
    composer.send_keys("> #{text}")
    assert_blocks composer, [ [ text, %w[quote] ] ]
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  # [text, block attributes] for each block of the Trix document
  def blocks(composer)
    evaluate_script(<<~JS, composer)
      arguments[0].editor.getDocument().getBlocks()
        .map((block) => [block.toString().replace(/\\n$/, ""), block.getAttributes()])
    JS
  end

  def assert_blocks(composer, expected)
    page.document.synchronize do
      actual = blocks(composer)
      raise Capybara::ExpectationNotMet, "expected #{expected.inspect}, got #{actual.inspect}" unless actual == expected
    end
  end

  # A phone's Enter is rendered a little later; the next key has to find
  # Trix's caret on the new line
  def assert_caret(composer, position)
    page.document.synchronize do
      range = evaluate_script("arguments[0].editor.getSelectedRange()", composer)
      raise Capybara::ExpectationNotMet, "expected the caret at #{position}, got #{range.inspect}" unless range == [ position, position ]
    end
  end

  # The caret at `position`, on a line that is no longer quoted
  def assert_plain_caret(composer, position)
    assert_caret composer, position
    assert_not evaluate_script("arguments[0].editor.attributeIsActive('quote')", composer)
  end

  def assert_quote_bar(element)
    width = evaluate_script("getComputedStyle(arguments[0]).borderLeftWidth", element)
    assert_operator width.to_f, :>=, 3, "expected a left bar on the quote, got border-left-width #{width}"
  end

  def clear(composer)
    execute_script("arguments[0].editor.loadHTML('')", composer)
    assert_blocks composer, [ [ "", [] ] ]
  end

  def trix_modifier
    page.evaluate_script("/Mac|^iP/.test(navigator.platform)") ? :command : :control
  end
end
