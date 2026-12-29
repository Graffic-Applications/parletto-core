require "application_system_test_case"

# Typed emoticons become emoji in the composer, as Slack's "Convert my typed
# emoticons to emoji" does (PCORE-865): ":) " turns into "🙂 " and Enter
# converts before sending. Settings → Appearance turns it off.
class ComposerEmoticonsTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  REPLY_COMPOSER = "trix-editor[aria-label='Reply in thread']".freeze
  # Not an iPhone: under that user agent Trix renders each Enter at once for
  # iOS dictation, and desktop Chrome then adds a second line of its own
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36".freeze

  def setup
    @created_objects = []
    @user = create_user("emoticons@example.com", "Emoticon Typist")
    @organization = create_organization("Emoticons Org")
    @channel = create_channel("emoticon-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
  end

  test "a typed :) and a space is sent as 🙂, URLs and code stay as typed" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("hi :) there")
    assert_text_in composer, "hi 🙂 there"
    composer.send_keys(:enter)
    assert_selector "[data-message-id]", text: "hi 🙂 there"
    assert_equal "hi 🙂 there", Message.last.content.to_plain_text.strip
    assert_text_in composer, ""

    # In steps: one send_keys can reach Trix as a single change
    composer.send_keys("see https://example.com/a :/ ")
    assert_text_in composer, "see https://example.com/a 😕 "
    composer.send_keys("ok `:)`")
    assert_text_in composer, "see https://example.com/a 😕 ok :)"
    composer.send_keys(" done")
    assert_text_in composer, "see https://example.com/a 😕 ok :) done"
    composer.send_keys(:enter)
    assert_selector "[data-message-id] code", exact_text: ":)"
    assert_selector "[data-message-id] a[href='https://example.com/a']"
  end

  test "Enter right after the emoticon converts it before sending, and undo brings it back" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")

    composer.send_keys("thanks <3")
    assert_text_in composer, "thanks <3"
    composer.send_keys(:enter)
    assert_selector "[data-message-id]", text: "thanks ❤️"
    assert_equal "thanks ❤️", Message.last.content.to_plain_text.strip

    assert_text_in composer, ""
    composer.send_keys(":D ")
    assert_text_in composer, "😃 "
    composer.send_keys([ trix_modifier, "z" ])
    assert_text_in composer, ":D "
    composer.send_keys("x")
    assert_text_in composer, ":D x"
  end

  test "the thread composer converts too" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Thread root</div>")
    visit organization_organization_channel_thread_path(@organization, @channel, root)
    composer = find("#{REPLY_COMPOSER}:focus")

    composer.send_keys(";) sure")
    assert_text_in composer, "😉 sure"
    composer.send_keys(:enter)
    assert_selector "[data-message-id]:not([data-message-id='#{root.id}'])", text: "😉 sure"
  end

  test "on a phone :) and a space is sent as 🙂" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    composer = find(COMPOSER)
    composer.click

    composer.send_keys(":) ok")
    assert_text_in composer, "🙂 ok"
    find("button[aria-label='Send message']").click
    assert_selector "[data-message-id]", text: "🙂 ok"
    assert_equal "🙂 ok", Message.last.content.to_plain_text.strip
  end

  test "turned off in Settings → Appearance, emoticons stay as typed" do
    visit "/user/settings/appearance"
    checkbox = find("#convert_emoticons", visible: :all)
    assert checkbox.checked?
    find("label[for='convert_emoticons']").click
    assert_no_selector "#convert_emoticons:checked", visible: :all
    page.document.synchronize do
      raise Capybara::ExpectationNotMet, "not saved yet" unless @user.reload.convert_emoticons == false
    end

    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")
    composer.send_keys("hi :) there")
    assert_text_in composer, "hi :) there"
    composer.send_keys(:enter)
    assert_selector "[data-message-id]", text: "hi :) there"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  # Trix's document, which is what gets sent, without its last newline
  def assert_text_in(composer, expected)
    page.document.synchronize do
      actual = evaluate_script("arguments[0].editor.getDocument().toString().replace(/\\n$/, '')", composer)
      raise Capybara::ExpectationNotMet, "expected #{expected.inspect}, got #{actual.inspect}" unless actual == expected
    end
  end

  def trix_modifier
    page.evaluate_script("/Mac|^iP/.test(navigator.platform)") ? :command : :control
  end
end
