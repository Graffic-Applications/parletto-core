require "application_system_test_case"

# Text size (PCORE-876): Settings → Appearance → Text size, kept on the
# device, puts data-text-size on <html>, which scales the root font size and
# with it every rem. On a phone at Largest the pages still fit the width and
# the composer still sends.
class TextSizeTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("text-size@example.com", "Tex Size")
    @organization = create_organization("Text Size Org")
    @channel = create_channel("text-size")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    Message.create!(user: @user, channel: @channel, content: "<div>Already here</div>")
  end

  def teardown
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  test "Largest makes the text bigger on a phone, survives a reload, fits the width and still sends" do
    page.driver.browser.execute_cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride",
                                    width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    log_in_as(@user)

    open_channel
    default_size = message_font_size
    assert_equal "16px", root_font_size

    open_appearance
    assert_checked_field "Default"
    assert_no_selector "html[data-text-size]"
    choose "Largest"
    assert_selector "html[data-text-size='largest']"
    assert_equal "20px", root_font_size
    assert_fits_width

    page.refresh
    assert_checked_field "Largest"
    assert_equal "20px", root_font_size
    assert_fits_width

    open_channel
    assert_operator message_font_size, :>, default_size
    assert_fits_width
    composer.click
    composer.send_keys("Sent at Largest")
    find("form:has(trix-editor[aria-label='Message #text-size']) [data-trix-send-button]").click
    # The "Sending…" row shows the text at once; only the server's row has an id
    within(log) { assert_selector "[data-message-id]", text: "Sent at Largest" }
    assert_equal "Sent at Largest", @channel.messages.order(:id).last.content.to_plain_text.strip

    open_appearance
    choose "Default"
    assert_no_selector "html[data-text-size]"
    assert_equal "16px", root_font_size
  end

  private

  def open_channel
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    assert_selector "main", style: { transform: "none" }
    within(log) { assert_text "Already here" }
  end

  def open_appearance
    visit user_settings_appearance_path
    assert_text "Text size"
    assert_selector "main", style: { transform: "none" }
  end

  def log
    find("[role='log'][aria-label='Messages in #text-size']")
  end

  def composer
    find("trix-editor[aria-label='Message #text-size']")
  end

  def root_font_size
    evaluate_script("getComputedStyle(document.documentElement).fontSize")
  end

  def message_font_size
    evaluate_script(<<~JS).to_f
      parseFloat(getComputedStyle(document.evaluate(
        "//*[@role='log']//*[text()[normalize-space()='Already here']]",
        document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null
      ).singleNodeValue).fontSize)
    JS
  end

  def assert_fits_width
    scroll_width, inner_width = evaluate_script("[document.documentElement.scrollWidth, window.innerWidth]")
    assert_operator scroll_width, :<=, inner_width, "the page is wider than the screen"
  end
end
