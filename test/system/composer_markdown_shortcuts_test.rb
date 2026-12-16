require "application_system_test_case"

# Typing "```", "1. ", "* " or "- " at the start of a line turns it into a code
# block, numbered list or bulleted list (PCORE-584), "> " into a quote
# (PCORE-641), and one undo brings back the typed characters. Anywhere else on a line they stay plain text.
class ComposerMarkdownShortcutsTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  REPLY_COMPOSER = "trix-editor[aria-label='Reply in thread']".freeze

  def setup
    @created_objects = []
    @user = create_user("markdown-shortcuts@example.com", "Markdown Shortcuts")
    @organization = create_organization("Markdown Shortcuts Org")
    @channel = create_channel("markdown-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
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

  private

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
