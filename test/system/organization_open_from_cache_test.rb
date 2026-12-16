require "application_system_test_case"

# The app opens straight into the organization this browser last saw the
# user in, from localStorage, instead of "Loading organization..." on every
# launch (PCORE-650). The server is still asked in the background, and its
# answer wins: an organization the user has left is left with the toast.
# The cache is per user, so the next person on the browser never opens
# from it, and Logout removes it.
class OrganizationOpenFromCacheTest < ApplicationSystemTestCase
  SPINNER = "Loading organization...".freeze

  def setup
    @created_objects = []
    @user = create_user("open-cache-ada@example.com", "Ada Cache")
    @home = @organization = create_organization("Cache Home Org")
    @lobby = create_channel("cache-lobby")
    @other = @organization = create_organization("Cache Other Org")
    @news = create_channel("cache-news")
    [ @lobby, @news ].each { |channel| ChannelMembership.find_or_create_by!(user: @user, channel: channel) }
  end

  def teardown
    [ @watcher, @app_script ].compact.each do |script|
      page.driver.browser.execute_cdp("Page.removeScriptToEvaluateOnNewDocument", identifier: script)
    end
    super
  end

  test "a reload opens the channel from the cache with no spinner, and still asks the server" do
    open_channel(@other, @news)
    assert cached_organization_ids.include?(@other.id), "the organizations should be cached"

    watch_for_spinner
    refresh

    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "cache-news"
    assert_not evaluate_script("window.__spinnerSeen"), "#{SPINNER} showed on a cached reload"
    # The background check went out all the same
    assert_operator evaluate_script("window.__organizationLists"), :>=, 1
  end

  # The control: without the cache the spinner shows, so the watcher sees it
  test "without the cache a reload waits for the server as before" do
    open_channel(@other, @news)

    # Cleared as the page loads: the last page's requests may still write it
    watch_for_spinner(clear_cache: true)
    refresh

    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "cache-news"
    assert evaluate_script("window.__spinnerSeen"), "the watcher should see #{SPINNER}"
  end

  test "a reload of an organization the user has left says so and opens their own" do
    open_channel(@other, @news)
    @user.update_column(:last_organization_id, @home.id)
    OrganizationMembership.find_by!(user: @user, organization: @other).destroy!

    refresh

    assert_text "You're no longer a member of that organization"
    assert_current_path "/organizations/#{@home.id}"
    assert_not cached_organization_ids.include?(@other.id), "the left organization should leave the cache"
  end

  # The Android and iOS apps load the same bundle in a WebView
  test "the app shell opens from the cache too" do
    fake_native_app
    open_channel(@other, @news)

    watch_for_spinner
    refresh

    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "cache-news"
    assert_not evaluate_script("window.__spinnerSeen"), "#{SPINNER} showed in the app"
  end

  test "Logout removes the cache and the next user never opens from it" do
    open_channel(@other, @news)
    bea = create_user("open-cache-bea@example.com", "Bea Cache")
    @user = bea
    bea_org = create_organization("Bea's Own Org")

    visit user_settings_path
    click_button "Logout"
    assert_current_path login_path
    assert_empty cache_keys

    log_in_as(bea)
    assert_current_path %r{\A/organizations/#{bea_org.id}}
    assert_no_text "Cache Other Org"
    assert_equal [ "organizations:#{bea.id}" ], cache_keys.grep(/\Aorganizations:/)
  end

  private

  def open_channel(organization, channel)
    log_in_as(@user) unless @logged_in
    @logged_in = true
    visit organization_organization_channel_path(organization, channel)
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: channel.name
  end

  # From before the app boots on every page from now on: whether the
  # spinner ever showed, and how many organization lists went out
  def watch_for_spinner(clear_cache: false)
    @watcher = page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      if (#{clear_cache}) localStorage.clear();
      window.__spinnerSeen = false;
      window.__organizationLists = 0;
      new MutationObserver(() => {
        if (document.body && document.body.textContent.includes(#{SPINNER.to_json})) window.__spinnerSeen = true;
      }).observe(document, { childList: true, subtree: true, characterData: true });
      const realFetch = window.fetch;
      window.fetch = (input, init) => {
        const url = typeof input === "string" ? input : input.url;
        if (/\\/api\\/v1\\/organizations(\\?|$)/.test(url)) window.__organizationLists += 1;
        return realFetch(input, init);
      };
    JS
  end

  # The app's user agent and a Capacitor bridge, as in
  # cross_organization_notification_test.rb
  def fake_native_app
    @app_script = page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 Chrome/150 ParlettoApp/1.0" });
      window.Capacitor = {
        getPlatform: () => "android",
        PluginHeaders: [{ name: "PushNotifications" }],
        nativePromise: () => Promise.resolve({ receive: "prompt", available: false }),
        addListener: () => ({ remove() {} }),
      };
    JS
  end

  def cached_organization_ids
    json = evaluate_script("localStorage.getItem('organizations:#{@user.id}')")
    json ? JSON.parse(json)["organizations"].map { |o| o["id"] } : []
  end

  def cache_keys
    evaluate_script("Object.keys(localStorage).filter((key) => /^(organizations|sidebar):/.test(key))")
  end
end
