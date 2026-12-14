require "application_system_test_case"

# A member who never opens Settings → Notifications still gets
# asked: after signing in on a new device, a "Turn on notifications" pop-up
# asks for the permission and subscribes this browser to Web Push in one
# click, and "Not now" keeps it away on this device. Chrome answers the
# permission question through CDP here, as a person clicking Allow would.
class NotificationsPromptTest < ApplicationSystemTestCase
  self.notifications_prompt = true

  PROMPT = "[role='dialog'][data-notifications-prompt]"
  IPHONE_WIDTH = 390
  ENDPOINT = "https://fcm.googleapis.com/fcm/send/notifications-prompt-test"

  def setup
    # Browser.grantPermissions in another test (the clipboard's) denies
    # every permission it doesn't name, notifications included
    page.driver.browser.execute_cdp("Browser.resetPermissions")
    @created_objects = []
    @owner = @user = create_user("prompt-owner@example.com", "Olive Owner")
    @organization = create_organization("Prompt Org")
    @channel = create_channel("prompt-room")
    @user = create_user("prompt-member@example.com", "Milo Member")
    OrganizationMembership.create!(user: @user, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
  end

  # The shared browser keeps permissions, the service worker and its
  # subscription, and the phone emulation
  def teardown
    visit "/robots.txt"
    page.evaluate_async_script(<<~JS)
      const done = arguments[0];
      navigator.serviceWorker.getRegistrations()
        .then((registrations) => Promise.all(registrations.map(async (registration) => {
          await (await registration.pushManager.getSubscription())?.unsubscribe();
          await registration.unregister();
        })))
        .then(() => done(), () => done());
    JS
    page.driver.browser.execute_cdp("Browser.resetPermissions")
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    super
  end

  test "Turn on asks for the permission and subscribes this device" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_equal "default", page.evaluate_script("Notification.permission")

    within(PROMPT) do
      assert_text "Turn on notifications"
      assert_link "Settings → Notifications", href: "/user/settings/notifications"
      allow_notifications
      stub_push_service
      click_button "Turn on"
    end

    assert_text "This device will be notified about new messages"
    assert_no_selector PROMPT
    subscription = wait_for_subscription
    assert_equal @user, subscription.user
    assert_equal ENDPOINT, subscription.endpoint
    assert_equal [ "p256dh-key", "auth-key" ], [ subscription.p256dh, subscription.auth ]
    assert page.evaluate_script("window.__subscribedWithKey"), "subscribed without the VAPID key"

    # Asked once: the next visit doesn't offer it again
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_no_selector PROMPT
  end

  test "Not now hides it on this device without asking" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    within(PROMPT) { click_button "Not now" }
    assert_no_selector PROMPT

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_no_selector PROMPT
    assert_equal "default", page.evaluate_script("Notification.permission")
    assert_equal 0, PushSubscription.where(user: @user).count
  end

  test "shown right after signing in, over the page" do
    log_in_as(@user)

    within(PROMPT) do
      assert_text "Hear about new messages on this device"
      assert_button "Not now"
    end
    # Nothing asked before a tap
    assert_equal "default", page.evaluate_script("Notification.permission")
  end

  test "on an iPhone-width screen it fits inside the screen" do
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
    log_in_as(@user)
    visit organization_path(@organization)

    within(PROMPT) { assert_button "Turn on" }
    wait_until_still(find(PROMPT))
    box = page.evaluate_script("document.querySelector(\"#{PROMPT}\").getBoundingClientRect().toJSON()")
    assert_operator box["left"], :>=, 0
    assert_operator box["right"], :<=, IPHONE_WIDTH
    heights = page.evaluate_script(<<~JS)
      Array.from(document.querySelectorAll("#{PROMPT} button")).map((button) => button.getBoundingClientRect().height)
    JS
    assert_equal 2, heights.size
    assert heights.all? { |height| height >= 44 }, "buttons are #{heights.inspect}px tall"
  end

  test "not offered once the permission was answered" do
    allow_notifications
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_no_selector PROMPT
  end

  private

  def allow_notifications
    page.driver.browser.execute_cdp("Browser.grantPermissions", origin: page.server_url,
      permissions: [ "notifications" ])
  end

  # Chrome's real subscribe registers with Google's push service over the
  # network, which took over 10 s under a full parallel run. Everything
  # before it (the permission, the service worker) and the POST stay real.
  def stub_push_service
    execute_script(<<~JS, ENDPOINT)
      const endpoint = arguments[0];
      PushManager.prototype.subscribe = async function (options) {
        window.__subscribedWithKey = options.applicationServerKey.byteLength === 65;
        return {
          endpoint,
          unsubscribe: async () => true,
          toJSON: () => ({ endpoint, keys: { p256dh: "p256dh-key", auth: "auth-key" } }),
        };
      };
    JS
  end

  def wait_for_subscription
    Timeout.timeout(Capybara.default_max_wait_time * 2) do
      loop do
        subscription = PushSubscription.find_by(user: @user)
        break subscription if subscription
        sleep 0.1
      end
    end
  end
end
