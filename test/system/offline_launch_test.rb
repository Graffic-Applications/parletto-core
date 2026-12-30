require "application_system_test_case"

# Opening the app offline (PCORE-879): the service worker answers the page
# from what it kept, and the app draws the sidebar and the conversation from
# this device's cache, with no error; back online the conversation catches
# up with what was posted meanwhile.
class OfflineLaunchSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("offline-reader@example.com", "Offline Reader")
    @organization = create_organization("Offline Org")
    @author = create_user("offline-author@example.com", "Offline Author")
    OrganizationMembership.create!(user: @author, organization: @organization, role: "member")
    @channel = create_channel("offline-room")
    @other_channel = create_channel("offline-elsewhere")
    [ @user, @author ].each do |user|
      user.ensure_membership_in(@channel)
      user.ensure_membership_in(@other_channel)
    end
    @last_read = MessageCreationService.create(params: { content: "<div>Read before the flight</div>" },
      user: @author, channel: @channel, organization: @organization)
  end

  def teardown
    network_offline(false) if @went_offline
    # The next test starts with no worker and nothing kept
    evaluate_async_script(<<~JS) rescue nil
      const done = arguments[0];
      Promise.all([
        navigator.serviceWorker.getRegistrations().then((all) => Promise.all(all.map((r) => r.unregister()))),
        caches.keys().then((names) => Promise.all(names.map((name) => caches.delete(name)))),
      ]).then(() => done(true), () => done(false));
    JS
    super
  end

  test "on the phone, the app opens offline on the sidebar and the last messages, and catches up online" do
    page.current_window.resize_to(390, 844)
    log_in_as(@user)
    channel_path = organization_organization_channel_path(@organization, @channel)
    visit channel_path
    assert_selector "[data-message-id='#{@last_read.id}']", text: "Read before the flight"

    # The worker takes the page from its next load on
    wait_for_service_worker
    await_cable_subscription { visit channel_path }
    assert_selector "[data-message-id='#{@last_read.id}']", text: "Read before the flight"
    wait_for_offline_shell
    wait_until("the conversation is kept") { cached_conversation_keys.include?("channel:#{@channel.id}") }

    network_offline(true)
    page.driver.browser.navigate.refresh

    assert_selector "[data-message-id='#{@last_read.id}']", text: "Read before the flight", wait: 10
    assert_selector "[data-connection-bar='offline']"
    assert_no_text "Couldn't load"
    assert_no_selector "[data-sonner-toast]"
    take_screenshot_if_requested("offline-channel")
    # The sidebar, from the phone's back arrow
    assert evaluate_script(<<~JS), "the sidebar should list both channels"
      ["offline-room", "offline-elsewhere"].every((name) => document.body.textContent.includes(name))
    JS

    posted = MessageCreationService.create(params: { content: "<div>Posted while you were away</div>" },
      user: @author, channel: @channel, organization: @organization)
    network_offline(false)

    assert_selector "[data-message-id='#{posted.id}']", text: "Posted while you were away", wait: 20
    assert_selector "[data-message-id='#{@last_read.id}']"
  end

  test "on the phone, a thread read before opens offline with its replies" do
    page.current_window.resize_to(390, 844)
    reply = Message.new(content: "<div>The reply you read</div>")
    ThreadReplyService.create(message: reply, user: @author, channel: @channel, root_message: @last_read,
      organization: @organization)
    log_in_as(@user)
    thread_path = organization_organization_channel_thread_path(@organization, @channel, @last_read.id)
    visit thread_path
    assert_selector "[data-message-id='#{reply.id}']", text: "The reply you read"
    wait_for_service_worker
    visit thread_path
    assert_selector "[data-message-id='#{reply.id}']", text: "The reply you read"
    wait_for_offline_shell
    wait_until("the channel and the thread are kept") do
      keys = cached_conversation_keys
      keys.include?("channel:#{@channel.id}") && keys.include?("thread:#{@channel.id}:#{@last_read.id}")
    end

    network_offline(true)
    page.driver.browser.navigate.refresh
    assert_selector "[data-message-id='#{reply.id}']", text: "The reply you read", wait: 10
    assert_no_text "Couldn't load"
    assert_no_selector "[data-sonner-toast]"
  end

  private
    def network_offline(offline)
      @went_offline = offline
      page.driver.browser.execute_cdp("Network.enable")
      page.driver.browser.execute_cdp("Network.emulateNetworkConditions",
        offline: offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1)
    end

    def wait_for_service_worker
      wait_until("the service worker is active") do
        evaluate_async_script(<<~JS)
          const done = arguments[0];
          navigator.serviceWorker.getRegistration().then((r) => done(!!(r && r.active)), () => done(false));
        JS
      end
    end

    def wait_for_offline_shell
      wait_until("the app page is kept for offline") do
        evaluate_async_script(<<~JS)
          const done = arguments[0];
          caches.match("/__offline/shell", { cacheName: "parletto-offline-v1" })
            .then((response) => done(!!response), () => done(false));
        JS
      end
    end

    # The conversations kept with messages in them
    def cached_conversation_keys
      evaluate_script(<<~JS)
        JSON.parse(window.localStorage.getItem("conversations:#{@user.id}") || "[]")
          .filter((entry) => (entry.value.messages || entry.value.replies || []).length > 0)
          .map((entry) => entry.key)
      JS
    end

    def wait_until(what, timeout: 10)
      deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + timeout
      until yield
        flunk "timed out waiting until #{what}" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
        sleep 0.1
      end
    end

    def take_screenshot_if_requested(name)
      path = ENV["OFFLINE_SCREENSHOT_DIR"]
      page.save_screenshot(File.join(path, "#{name}.png")) if path
    end
end
