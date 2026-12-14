require "application_system_test_case"

# A notification for a message in another organization than the one open
# switches to that organization and opens the message, as picking it in the
# switcher and clicking the channel would (PCORE-603). Tapping one in the
# iOS or Android app navigates inside the page already open; clicking an
# in-app browser notification loads its url. The app's Capacitor bridge is
# faked: the page passes for the app by its user agent, and the test fires
# the push plugin's tap event itself.
class CrossOrganizationNotificationTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze
  def setup
    page.driver.browser.execute_cdp("Browser.resetPermissions")
    @created_objects = []
    @sender = @user = create_user("cross-org-sender@example.com", "Ada Sender")
    @other = create_organization("Other Org")
    @organization = @other
    @news = create_channel("news")
    @user = create_user("cross-org-member@example.com", "Bea Member")
    @home = create_organization("Home Org")
    @organization = @home
    @lobby = create_channel("lobby")
    OrganizationMembership.create!(user: @user, organization: @other, role: "member")
    ChannelMembership.find_or_create_by!(user: @user, channel: @news)
    ChannelMembership.find_or_create_by!(user: @sender, channel: @news)
    ChannelMembership.find_or_create_by!(user: @user, channel: @lobby)
    @root = post(@news, "Roadmap thread", user: @user)
    # The user's last organization is the home one, where the page opens
    @user.update_column(:last_organization_id, @home.id)
    # Switching to the other organization would reopen this one (PCORE-619);
    # a notification opens its own channel instead
    @organization = @other
    @random = create_channel("random")
    ChannelMembership.find_or_create_by!(user: @user, channel: @random)
    OrganizationMembership.find_by!(user: @user, organization: @other).update_column(:last_channel_id, @random.id)
  end

  def teardown
    page.driver.browser.execute_cdp("Page.removeScriptToEvaluateOnNewDocument", identifier: @script) if @script
    page.driver.browser.execute_cdp("Browser.resetPermissions")
    super
  end

  test "tapping a native push for a message in another organization switches to it and shows the message" do
    fake_native_app
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@home, @lobby) }
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "lobby"

    message = post(@news, "Over in the other org")
    tap_notification "/organizations/#{@other.id}/channels/#{@news.id}?message=#{message.id}"

    assert_current_path "/organizations/#{@other.id}/channels/#{@news.id}", ignore_query: true
    assert_selector "[data-message-id='#{message.id}']", text: "Over in the other org"
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "news"
    assert_no_selector "nav[aria-label='Channels and direct messages'] a", text: "lobby"
    assert_no_text "Channel not found"
    assert_equal @other.id, @user.reload.last_organization_id
  end

  # The tab's organization is its URL (tabOrganization.ts, PCORE-610): after
  # the tap the tab's requests go to the new organization, and another window
  # still in the old one keeps sending there
  test "after a tap into another organization this tab works there and another window stays put" do
    fake_native_app
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@home, @lobby) }
    assert_selector COMPOSER
    window_home = current_window
    other_window = open_new_window
    within_window(other_window) do
      visit organization_organization_channel_path(@home, @lobby)
      assert_selector COMPOSER
    end

    within_window(window_home) do
      message = post(@news, "Tap me")
      tap_notification "/organizations/#{@other.id}/channels/#{@news.id}?message=#{message.id}"
      assert_selector "[data-message-id='#{message.id}']", text: "Tap me"
      send_message "Answer in news"
    end
    within_window(other_window) { send_message "Still in lobby" }

    assert @news.messages.exists?(plain_text: "Answer in news")
    assert @lobby.messages.exists?(plain_text: "Still in lobby")
    assert_empty browser_console_errors.grep(/404/), "no request should 404"
  ensure
    other_window&.close
  end

  test "tapping a native push for a thread reply in another organization opens the thread" do
    fake_native_app
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@home, @lobby) }
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "lobby"

    reply = ThreadReplyService.create(message: Message.new(content: "<div>A reply over there</div>"),
      user: @sender, channel: @news, root_message: @root, organization: @other).message
    tap_notification "/organizations/#{@other.id}/channels/#{@news.id}/threads/#{@root.id}?message=#{reply.id}"

    assert_current_path "/organizations/#{@other.id}/channels/#{@news.id}/threads/#{@root.id}", ignore_query: true
    assert_selector "[data-message-id='#{reply.id}']", text: "A reply over there"
    assert_no_text "Channel not found"
  end

  test "tapping a push for an organization the user has left says so and opens their own" do
    fake_native_app
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@home, @lobby) }
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "lobby"

    message = post(@news, "Said after they left")
    OrganizationMembership.find_by!(user: @user, organization: @other).destroy!
    tap_notification "/organizations/#{@other.id}/channels/#{@news.id}?message=#{message.id}"

    assert_text "You're no longer a member of that organization"
    assert_current_path "/organizations/#{@home.id}"
    assert_no_text "Said after they left"
  end

  test "clicking an in-app notification for another organization's message opens it there" do
    record_notifications
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@home, @lobby) }
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "lobby"
    execute_script("window.__hidden = true")

    message = post(@news, "Hidden tab news")
    shown = wait_for_notification("channel-#{@news.id}")
    assert_equal "/organizations/#{@other.id}/channels/#{@news.id}?message=#{message.id}", shown["url"]

    execute_script("window.__hidden = false; window.__notifications.at(-1).onclick({ preventDefault() {} })")

    assert_current_path "/organizations/#{@other.id}/channels/#{@news.id}", ignore_query: true
    assert_selector "[data-message-id='#{message.id}']", text: "Hidden tab news"
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "news"
  end

  private

  def send_message(text)
    find(COMPOSER).send_keys(text, :enter)
    assert_selector "[data-message-id]", text: text
  end

  def post(channel, text, user: @sender)
    MessageCreationService.create(params: { content: "<div>#{text}</div>" },
      user: user, channel: channel, organization: channel.organization)
  end

  # The app's user agent and the bridge calls useNativePush makes: the push
  # plugin is there, permission isn't asked, and listeners are kept so the
  # test can fire a tap
  def fake_native_app
    @script = page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 Chrome/150 ParlettoApp/1.0" });
      window.__listeners = {};
      window.Capacitor = {
        getPlatform: () => "android",
        PluginHeaders: [{ name: "PushNotifications" }],
        nativePromise: () => Promise.resolve({ receive: "prompt", available: false }),
        addListener: (plugin, event, callback) => {
          (window.__listeners[event] ||= []).push(callback);
          return { remove() {} };
        },
      };
    JS
  end

  def tap_notification(url)
    execute_script(<<~JS, url)
      (window.__listeners.pushNotificationActionPerformed || []).forEach((callback) =>
        callback({ notification: { data: { url: arguments[0] } } }));
    JS
  end

  # Notifications the page creates, with their url, in a tab that passes
  # for hidden while window.__hidden is set
  def record_notifications
    page.driver.browser.execute_cdp("Browser.grantPermissions", origin: page.server_url,
      permissions: [ "notifications" ])
    @script = page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      window.__notifications = [];
      window.__hidden = false;
      Object.defineProperty(document, "visibilityState", {
        configurable: true, get: () => (window.__hidden ? "hidden" : "visible"),
      });
      const Real = window.Notification;
      function Recorder(title, options) {
        const notification = { title, tag: options && options.tag, url: options && options.data && options.data.url, close() {} };
        window.__notifications.push(notification);
        return notification;
      }
      Object.defineProperty(Recorder, "permission", { get: () => Real.permission });
      Recorder.requestPermission = (...args) => Real.requestPermission(...args);
      window.Notification = Recorder;
    JS
  end

  def wait_for_notification(tag)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    loop do
      shown = evaluate_script("window.__notifications.map(({ title, tag, url }) => ({ title, tag, url }))")
      match = shown.find { |n| n["tag"] == tag }
      return match if match
      flunk "No notification #{tag}; shown: #{shown.inspect}" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.1
    end
  end
end
