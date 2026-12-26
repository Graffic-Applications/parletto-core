require "application_system_test_case"

# *bold*, _italic_, ~strike~ and `code` turn into formatted text as the
# closing marker is typed, as in Slack (PCORE-723). Markers inside words, empty
# spans and anything inside code stay text, and Backspace or undo right after
# the conversion brings the markers back.
class ComposerInlineMarkdownTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("inline-markdown@example.com", "Inline Markdown")
    @organization = create_organization("Inline Markdown Org")
    @channel = create_channel("inline-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
  end

  test "each marker pair formats its text and typing on is plain" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    { "*" => "bold", "_" => "italic", "~" => "strike", "`" => "inlineCode" }.each do |marker, attribute|
      clear(composer)
      composer.send_keys("say #{marker}hi#{marker}")
      assert_pieces composer, [ [ "say ", [] ], [ "hi", [ attribute ] ] ]
      composer.send_keys(" there")
      assert_pieces composer, [ [ "say ", [] ], [ "hi", [ attribute ] ], [ " there", [] ] ]
    end
  end

  test "a message with inline code keeps it when loaded for editing" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")
    execute_script("arguments[0].editor.loadHTML('<div>run <code>make</code> now</div>')", composer)
    assert_pieces composer, [ [ "run ", [] ], [ "make", [ "inlineCode" ] ], [ " now", [] ] ]
  end

  test "markers inside words, empty spans and code stay text" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("snake_case_name 2*3*4 ** a~b~ *a *")
    assert_pieces composer, [ [ "snake_case_name 2*3*4 ** a~b~ *a *", [] ] ]

    clear(composer)
    composer.send_keys("`a *b c`")
    assert_pieces composer, [ [ "a *b c", [ "inlineCode" ] ] ]
    # Back inside the code span
    execute_script("arguments[0].editor.setSelectedRange([4, 4])", composer)
    composer.send_keys("*")
    assert_pieces composer, [ [ "a *b* c", [ "inlineCode" ] ] ]

    clear(composer)
    composer.send_keys("```")
    assert_pieces composer, []
    assert evaluate_script("arguments[0].editor.attributeIsActive('code')", composer)
    composer.send_keys("*hi*")
    assert_equal "*hi*\n", document_text(composer)
  end

  test "Backspace or undo right after the conversion brings the markers back" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("*hi*")
    assert_pieces composer, [ [ "hi", [ "bold" ] ] ]
    composer.send_keys(:backspace)
    assert_pieces composer, [ [ "*hi*", [] ] ]
    assert_equal [ 4, 4 ], selected_range(composer)
    # A space after the restored markers leaves them as text
    composer.send_keys(" x")
    assert_pieces composer, [ [ "*hi* x", [] ] ]

    clear(composer)
    composer.send_keys("_hi_")
    assert_pieces composer, [ [ "hi", [ "italic" ] ] ]
    composer.send_keys([ trix_modifier, "z" ])
    assert_pieces composer, [ [ "_hi_", [] ] ]
    assert_equal [ 4, 4 ], selected_range(composer)
  end

  test "on a phone a typed *hi* is sent bold" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    composer = find(COMPOSER)
    composer.click
    composer.send_keys("*hi*")
    composer.send_keys(" there")
    assert_pieces composer, [ [ "hi", [ "bold" ] ], [ " there", [] ] ]
    composer.send_keys(" `run`")
    assert_pieces composer, [ [ "hi", [ "bold" ] ], [ " there ", [] ], [ "run", [ "inlineCode" ] ] ]
    find("button[aria-label='Send message']").click

    message = find("[data-message-id]", text: "hi there run")
    assert message.has_css?("strong", exact_text: "hi")
    assert message.has_css?("code", exact_text: "run")
    assert_not message.has_text?("*hi*")
  end

  private

  # [text, text attributes] for each piece of the Trix document
  def pieces(composer)
    evaluate_script(<<~JS, composer)
      arguments[0].editor.getDocument().getBlocks().flatMap((block) =>
        block.text.getPieces()
          .map((piece) => [piece.toString(), Object.keys(piece.getAttributes()).sort()])
          .filter(([text]) => text !== "\\n"))
    JS
  end

  def assert_pieces(composer, expected)
    page.document.synchronize do
      actual = pieces(composer)
      raise Capybara::ExpectationNotMet, "expected #{expected.inspect}, got #{actual.inspect}" unless actual == expected
    end
  end

  def document_text(composer)
    evaluate_script("arguments[0].editor.getDocument().toString()", composer)
  end

  def selected_range(composer)
    evaluate_script("arguments[0].editor.getSelectedRange()", composer)
  end

  def clear(composer)
    execute_script("arguments[0].editor.loadHTML('')", composer)
    assert_pieces composer, []
  end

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
end
