require "application_system_test_case"

# A URL in a sent message is a link however it was entered (PCORE-779). The
# composer links it only on paste or a space/Enter keydown, so a URL sent with
# the Send button, or put in by a phone keyboard that sends no key events,
# was plain text. A link to a message on this server opens in the app.
class MessageBareUrlLinksTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("bare-url@example.com", "Bare Url")
    @organization = create_organization("Bare Url Org")
    @channel = create_channel("bare-url-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @linked = Message.create!(user: @user, channel: @channel, content: "<div>The linked message</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
  end

  test "on a desktop, a URL typed as the last word and sent with Enter is a link" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")
    composer.send_keys("look at https://example.com/a", :enter)

    # Once: the composer's Enter-time link raced the send, which stored the
    # URL twice
    assert_selector ".prose a[href='https://example.com/a'][target='_blank']", text: "https://example.com/a", count: 1
    assert_selector ".prose", text: /\Alook at https:\/\/example\.com\/a\z/
  end

  test "on a desktop, a URL typed and followed by a space is linked once" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")
    composer.send_keys("see https://example.com/c now", :enter)

    assert_selector ".prose a[href='https://example.com/c']", text: "https://example.com/c", count: 1
    assert_selector ".prose", text: /\Asee https:\/\/example\.com\/c now\z/
  end

  test "on a desktop, a URL put in without key events, as autocorrect or a paste, is a link" do
    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")
    # No space or Enter keydown follows the URL, so the composer never links it
    execute_script("arguments[0].editor.insertString(arguments[1])", composer, "www.example.com/b, then more")
    composer.send_keys(:enter)

    assert_selector ".prose a[href='https://www.example.com/b']", text: "www.example.com/b", count: 1
    assert_selector ".prose", text: "www.example.com/b, then more"
  end

  test "on a phone, a message link put in without key events and sent opens in the app" do
    emulate_phone(390)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    composer = find(COMPOSER)
    url = "#{evaluate_script("window.location.origin")}#{organization_organization_channel_path(@organization, @channel)}?message=#{@linked.id}"
    # A phone keyboard's input: text arrives with no " " keydown
    execute_script("arguments[0].focus(); arguments[0].editor.insertString(arguments[1])", composer, "see #{url}")
    find("button[aria-label='Send message']").click

    path = "/organizations/#{@organization.id}/channels/#{@channel.id}?message=#{@linked.id}"
    link = find(".prose a[href='#{path}']", text: url)
    assert_nil link[:target].presence
    link.click

    assert_equal 1, windows.size
    assert_current_path path
    assert_selector "[data-message-id='#{@linked.id}']", text: "The linked message"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone(width)
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: width, height: 844, deviceScaleFactor: 3, mobile: true)
  end
end
