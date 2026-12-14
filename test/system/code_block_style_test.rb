require "application_system_test_case"

# A code block (Trix <pre>) looks like a GitHub one in the composer and in the
# sent message: tinted background, border, rounded corners, padding, a smaller
# monospace font, and long lines scroll instead of widening the message
# (PCORE-589).
class CodeBlockStyleTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  LONG_LINE = "x = #{'long_identifier_' * 20}".freeze

  def setup
    @created_objects = []
    @user = create_user("code-block-style@example.com", "Code Block Style")
    @organization = create_organization("Code Block Style Org")
    @channel = create_channel("code-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
  end

  test "the composer and the sent message style the code block" do
    log_in_as(@user)
    page.driver.browser.execute_cdp("Emulation.setEmulatedMedia", features: [ { name: "prefers-color-scheme", value: "light" } ])
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("```")
    assert_selector "#{COMPOSER} pre"
    [ "def greet(name)", [ :shift, :enter ], "  puts name", [ :shift, :enter ], LONG_LINE ].each { |keys| composer.send_keys(keys) }
    # Selenium reads no visible text inside the contenteditable pre
    composer.assert_selector "pre", text: "def greet", visible: :all
    save_screenshot_if_requested("composer")
    assert_code_block_style "#{COMPOSER} pre"

    composer.send_keys(:enter)
    message_pre = "[data-message-id] pre"
    assert_selector message_pre, text: "puts name"
    save_screenshot_if_requested("message")
    assert_code_block_style message_pre

    # The long line scrolls inside the block; the message keeps its width
    widths = evaluate_script(<<~JS)
      (() => {
        const pre = document.querySelector(#{message_pre.to_json});
        const message = pre.closest("[data-message-id]");
        return [pre.scrollWidth, pre.clientWidth, message.scrollWidth, message.clientWidth];
      })()
    JS
    assert_operator widths[0], :>, widths[1], "the long line should overflow the pre"
    assert_equal widths[3], widths[2], "the message itself should not overflow"
  ensure
    page.driver.browser.execute_cdp("Emulation.setEmulatedMedia", features: [])
  end

  test "dark theme keeps the block readable" do
    Message.create!(user: @user, channel: @channel, content: "<pre>SELECT 1;\nSELECT 2;</pre>")
    log_in_as(@user)
    page.driver.browser.execute_cdp("Emulation.setEmulatedMedia", features: [ { name: "prefers-color-scheme", value: "dark" } ])
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "html.dark"

    pre = "[data-message-id] pre"
    assert_selector pre, text: "SELECT 1;"
    save_screenshot_if_requested("message-dark")
    assert_code_block_style pre
    background, color = evaluate_script(<<~JS)
      (() => {
        const style = getComputedStyle(document.querySelector(#{pre.to_json}));
        return [style.backgroundColor, style.color];
      })()
    JS
    assert_operator lightness(background), :<, 0.4, "dark background expected, got #{background}"
    assert_operator lightness(color), :>, 0.7, "light text expected, got #{color}"
  ensure
    page.driver.browser.execute_cdp("Emulation.setEmulatedMedia", features: [])
  end

  private

  def assert_code_block_style(selector)
    style = evaluate_script(<<~JS)
      (() => {
        const element = document.querySelector(#{selector.to_json});
        const style = getComputedStyle(element);
        const parent = getComputedStyle(element.parentElement.closest("trix-editor, [data-message-id]"));
        return {
          background: style.backgroundColor,
          pageBackground: parent.backgroundColor,
          border: style.borderTopWidth + " " + style.borderTopStyle,
          radius: parseFloat(style.borderTopLeftRadius),
          padding: parseFloat(style.paddingLeft),
          fontFamily: style.fontFamily,
          fontSize: parseFloat(style.fontSize),
          parentFontSize: parseFloat(getComputedStyle(element.parentElement).fontSize),
          overflowX: style.overflowX,
          whiteSpace: style.whiteSpace
        };
      })()
    JS

    refute_includes [ "rgba(0, 0, 0, 0)", "transparent", style["pageBackground"] ], style["background"], "code block needs its own background: #{style}"
    assert_equal "1px solid", style["border"]
    assert_operator style["radius"], :>=, 4
    assert_operator style["padding"], :>=, 8
    assert_match(/mono/i, style["fontFamily"])
    assert_operator style["fontSize"], :<=, 14
    assert_equal "auto", style["overflowX"]
    assert_equal "pre", style["whiteSpace"]
  end

  # Perceived lightness (0..1) of an rgb()/oklch()/color() computed value
  def lightness(css)
    if (m = css.match(/oklch\(([\d.]+)(%?)/))
      value = m[1].to_f
      m[2] == "%" ? value / 100 : value
    else
      r, g, b = css.scan(/[\d.]+/).first(3).map(&:to_f)
      (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    end
  end

  # SCREENSHOT_DIR=tmp/shots saves the before/after images for the PR
  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
