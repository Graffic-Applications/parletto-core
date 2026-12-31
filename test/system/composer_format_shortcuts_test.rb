require "application_system_test_case"

# Slack's formatting keys in the composer (PCORE-927): Ctrl/Cmd+Shift+X strikes
# the selection through, Ctrl/Cmd+Shift+7 starts a numbered list.
class ComposerFormatShortcutsTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @user = create_user("format-shortcuts@example.com", "Format Keys")
    @organization = create_organization("Format Shortcuts Org")
    @channel = create_channel("format-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  test "Ctrl+Shift+X strikes the selection through and Ctrl+Shift+7 starts a numbered list" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("hello")
    assert_equal "hello\n", document_text(composer)
    # Trix renders the last keys late and puts the caret back at the end
    page.document.synchronize do
      execute_script("arguments[0].editor.setSelectedRange([0, 5])", composer)
      sleep 0.2
      raise Capybara::ExpectationNotMet unless evaluate_script("arguments[0].editor.getSelectedRange()", composer) == [ 0, 5 ]
    end
    composer.send_keys([ :control, :shift, "x" ])
    assert evaluate_script("arguments[0].editor.attributeIsActive('strike')", composer)
    composer.send_keys(:enter)

    within("[data-message-id]", text: "hello") { assert_selector "del", text: "hello" }
    assert_includes Message.last.content.body.to_html, "<del>hello</del>"

    composer.send_keys([ :control, :shift, "7" ], "one", [ :shift, :enter ], "two")
    assert evaluate_script("arguments[0].editor.attributeIsActive('number')", composer)
    composer.send_keys(:enter)

    within("[data-message-id]", text: "two") do
      assert_selector "ol > li", count: 2
      assert_selector "ol > li", text: "one"
      assert_selector "ol > li", text: "two"
    end
  end

  # PCORE-946: with no selection, what is typed next stays code until the
  # keys are pressed again, as in Slack
  test "Ctrl+Shift+C at a caret codes what is typed until it is pressed again" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("run ", [ :control, :shift, "c" ], "fmt test", [ :control, :shift, "c" ], " now")
    assert_equal "run fmt test now\n", document_text(composer)
    composer.send_keys(:enter)

    within("[data-message-id]", text: "fmt test") { assert_selector "code", exact_text: "fmt test" }
    assert_includes Message.last.content.body.to_html, "run <code>fmt test</code> now"
  end

  # PCORE-966: one key at a time at a human pace, Trix takes inline code off
  # the caret again after each character, which coded only the first one and
  # made the second toggle turn code back on
  test "Ctrl or Cmd+Shift+C codes every character typed one at a time" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    [ :control, :meta ].each do |modifier|
      composer.send_keys([ modifier, :shift, "c" ])
      type_slowly(composer, "codey")
      composer.send_keys([ modifier, :shift, "c" ])
      type_slowly(composer, " plain")

      assert_equal "codey plain\n", document_text(composer)
      within(composer) { assert_selector "code", count: 1, exact_text: "codey" }
      composer.send_keys(:enter)

      assert_selector "[data-message-id] code", count: modifier == :control ? 1 : 2, exact_text: "codey"
      html = Message.last.content.body.to_html
      # Trix writes a space right after code at the start of a line as &nbsp;
      assert_match %r{<code>codey</code>(?: |&nbsp;)plain}, html
      assert_equal 1, html.scan("<code>").size, html
    end
  end

  private

  def type_slowly(composer, text)
    text.each_char do |char|
      composer.send_keys(char)
      sleep 0.15
    end
  end

  def document_text(composer)
    evaluate_script("arguments[0].editor.getDocument().toString()", composer)
  end
end
