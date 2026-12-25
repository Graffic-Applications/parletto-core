require "application_system_test_case"

# PCORE-716: on a phone, a message sent with the send button came back into
# the composer, and a second tap posted it again. A draft save still on its
# way when the message was sent got to the server after the send, and its
# push put the text back in the emptied composer. Sending now leaves the
# composer empty and the draft gone, whatever late pushes of it arrive, and
# two quick taps post once.
class ComposerSendClearsSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  SEND_BUTTON = "form button[data-trix-send-button]".freeze
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 " \
               "(KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36".freeze

  def setup
    @created_objects = []
    @user = create_user("composer-send@example.com", "Composer Send")
    @organization = create_organization("Composer Send Org")
    @channel = create_channel("composer-send-room")
    @other_channel = create_channel("composer-send-other")
    [ @channel, @other_channel ].each { |channel| ChannelMembership.find_or_create_by!(user: @user, channel: channel) }
    log_in_as(@user)
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 412, height: 915, deviceScaleFactor: 3, mobile: true)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "the send button empties the composer for good while a draft save is on its way" do
    # A slow phone network: the draft save is held until the message is sent.
    # The editor records any text that comes back after the send.
    composer = find(COMPOSER)
    execute_script(<<~JS)
      const fetch = window.fetch;
      window.__saving = false;
      window.fetch = (input, init) => {
        if (init?.method === "PUT" && String(input).includes("/api/v1/drafts")) {
          window.__saving = true;
          return new Promise((resolve) => setTimeout(resolve, 1500)).then(() => fetch(input, init));
        }
        if (init?.method === "DELETE" && String(input).includes("/api/v1/drafts")) {
          return fetch(input, init).finally(() => (window.__removed = true));
        }
        return fetch(input, init);
      };
      window.__refilled = [];
      document.querySelector("#{COMPOSER}").addEventListener("trix-change", (event) => {
        const text = event.target.editor.getDocument().toString().trim();
        if (window.__sent && text) window.__refilled.push(text);
      });
    JS
    composer.click
    composer.send_keys("Buy bread")
    # The save after the typing pause has gone out
    Timeout.timeout(Capybara.default_max_wait_time) { sleep 0.05 until evaluate_script("window.__saving") }

    execute_script("window.__sent = true")
    find(SEND_BUTTON).click

    assert_selector "#messages", text: "Buy bread"
    assert_selector COMPOSER, exact_text: ""
    # The held save reaches the server and pushes the draft back; then this
    # device removes it there
    Timeout.timeout(Capybara.default_max_wait_time) { sleep 0.1 until evaluate_script("window.__removed") }
    assert_not Draft.exists?(user: @user, channel: @channel)
    # A later push, for another channel, shows the first ones were handled
    NotificationBroadcaster.deliver(user: @user, payload: {
      type: "draft_update", organization_id: @organization.id, channel_id: @other_channel.id,
      parent_message_id: nil, body: "<div>Elsewhere</div>", updated_at: Time.current.iso8601(3)
    })
    Timeout.timeout(Capybara.default_max_wait_time) { sleep 0.1 until local_draft(@other_channel) }

    assert_equal [], evaluate_script("window.__refilled")
    assert_selector COMPOSER, exact_text: ""
    assert_nil local_draft(@channel)
    assert_equal 1, @channel.messages.count
  end

  test "two quick taps on the send button post the message once" do
    composer = find(COMPOSER)
    composer.click
    composer.send_keys("Only once")
    button = find(SEND_BUTTON)

    execute_script("arguments[0].click(); arguments[0].click()", button)

    assert_selector "#messages", text: "Only once"
    assert_selector COMPOSER, exact_text: ""
    # A tap after the send has gone sends nothing either
    button.click
    wait_until_still(find("#messages", text: "Only once"))
    assert_equal 1, @channel.messages.count
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def local_draft(channel)
    execute_script("return localStorage.getItem(arguments[0])",
      "draft:#{@user.id}:#{@organization.id}:channel:#{channel.id}")
  end
end
