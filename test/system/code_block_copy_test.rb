require "application_system_test_case"

# A code block in a sent message has a Copy button in its top-right corner
# while the pointer is over it, as in Slack; it copies the block alone and
# says "Copied" for a moment (PCORE-908). The stored HTML is untouched.
class CodeBlockCopyTest < ApplicationSystemTestCase
  BUTTON = "[data-code-block-copy] button".freeze

  def setup
    @created_objects = []
    @user = create_user("code-block-copy@example.com", "Code Block Copy")
    @organization = create_organization("Code Block Copy Org")
    @channel = create_channel("code-copy-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @content = "<div>Run these:</div><pre>SELECT 1;\nSELECT 2;</pre><div>then</div><pre>puts 'done'</pre>"
    @message = Message.create!(user: @user, channel: @channel, content: @content)
  end

  def teardown
    cdp("Browser.resetPermissions")
    super
  end

  test "hovering a code block shows Copy, which copies that block's text" do
    cdp("Browser.grantPermissions", permissions: %w[clipboardReadWrite clipboardSanitizedWrite])
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before hovering
    assert_selector "main", style: { transform: "none" }

    message = find("#messages [data-message-id='#{@message.id}']")
    blocks = message.all("[data-code-block]", count: 2)
    message.assert_no_selector BUTTON, visible: true

    blocks.first.hover
    copy = blocks.first.find(BUTTON, visible: true)
    assert_equal "Copy code", copy["aria-label"]
    blocks.last.assert_no_selector BUTTON, visible: true
    save_screenshot_if_requested("code-block-copy-hover")

    copy.click
    blocks.first.assert_selector BUTTON, text: "Copied"
    assert_equal "SELECT 1;\nSELECT 2;", clipboard_text
    save_screenshot_if_requested("code-block-copied")
    blocks.first.assert_selector BUTTON, text: "Copy", wait: 3

    blocks.last.hover
    blocks.last.find(BUTTON, visible: true).click
    assert_equal "puts 'done'", clipboard_text

    # Only the page changes
    assert_no_match(/data-code-block/, @message.reload.content.to_s)
  end

  test "the button takes keyboard focus and shows while it has it" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    button = first("#messages #{BUTTON}", visible: :all)
    execute_script("arguments[0].focus()", button)
    assert_selector "#messages [data-code-block-copy]:focus-within", style: { opacity: "1" }
    assert_equal button, page.active_element
  end

  private

  def clipboard_text
    page.evaluate_async_script("navigator.clipboard.readText().then(arguments[0])")
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  # SCREENSHOT_DIR=tmp/shots saves the images for the PR
  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
