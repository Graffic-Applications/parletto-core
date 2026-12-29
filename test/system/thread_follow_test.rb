require "application_system_test_case"

# Follow thread from the hover bar's More menu (PCORE-858): a member who
# never wrote in a thread follows it, and the next reply lists it on their
# Threads page and shows them an in-app notification, as for a replier. The
# page records each Notification it creates; the tab is made hidden by
# overriding document.visibilityState (as in in_app_notifications_test.rb).
class ThreadFollowTest < ApplicationSystemTestCase
  def setup
    page.driver.browser.execute_cdp("Browser.resetPermissions")
    @created_objects = []
    @author = @user = create_user("follow-sys-author@example.com", "Ada Author")
    @organization = create_organization("Follow Sys Org")
    @launch = create_channel("launch")
    @user = create_user("follow-sys-reader@example.com", "Bea Reader")
    OrganizationMembership.create!(user: @user, organization: @organization, role: "member")
    [ @author, @user ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @launch) }
    @root = MessageCreationService.create(params: { content: "<div>Launch checklist</div>" },
      user: @author, channel: @launch, organization: @organization)
    reply("First item done")

    page.driver.browser.execute_cdp("Browser.grantPermissions", origin: page.server_url,
      permissions: [ "notifications" ])
    @recorder = page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      window.__shown = [];
      window.__hidden = false;
      Object.defineProperty(document, "visibilityState", {
        configurable: true, get: () => (window.__hidden ? "hidden" : "visible"),
      });
      const Real = window.Notification;
      function Recorder(title, options) {
        window.__shown.push({ title, tag: options && options.tag });
        return { close() {} };
      }
      Object.defineProperty(Recorder, "permission", { get: () => Real.permission });
      Recorder.requestPermission = (...args) => Real.requestPermission(...args);
      window.Notification = Recorder;
    JS
  end

  def teardown
    page.driver.browser.execute_cdp("Page.removeScriptToEvaluateOnNewDocument", identifier: @recorder) if @recorder
    page.driver.browser.execute_cdp("Browser.resetPermissions")
    super
  end

  test "following a thread from the message menu lists it on Threads and notifies of the next reply" do
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @launch)
    assert_selector "main", style: { transform: "none" }

    root = find("#messages [data-message-id='#{@root.id}']")
    root.hover
    within(root) { find("button[aria-label='More actions']").click }
    within("[role='menu'][aria-label='More actions']") { find("[role='menuitem']", text: "Follow thread").click }
    assert_no_selector "[role='menu']"
    wait_until { ThreadParticipation.find_by(user: @user, root_message: @root)&.following }

    await_cable_subscription { visit organization_organization_threads_path(@organization) }
    assert_text "Launch checklist"
    execute_script("window.__hidden = true")

    reply("Second item done")

    assert_shown title: "New comment on thread in launch", tag: "thread-#{@root.id}"
    assert_text "Second item done"
  end

  private

  def reply(text)
    ThreadReplyService.create(message: Message.new(content: "<div>#{text}</div>"), user: @author,
      channel: @launch, root_message: @root, organization: @organization)
  end

  def wait_until
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    until yield
      flunk "Timed out" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.1
    end
  end

  def shown
    evaluate_script("window.__shown")
  end

  def assert_shown(title:, tag:)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    match = ->(n) { n["tag"] == tag && (title === n["title"]) }
    until shown.any?(&match)
      flunk "No notification #{title.inspect} (#{tag}); shown: #{shown.inspect}" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.1
    end
  end
end
