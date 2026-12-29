require "application_system_test_case"

# A tab in the background shows an in-app browser notification for a new
# message on every page, not only with a channel open: on a phone the
# screen without a channel is the sidebar, and it showed none. The channel
# being viewed still shows none. The page records each Notification it
# creates; the tab is made hidden by overriding document.visibilityState.
class InAppNotificationsTest < ApplicationSystemTestCase
  MENTION = %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">@Bea Browser</span>","contentType":"text/x-mention"}'></figure>)

  def setup
    page.driver.browser.execute_cdp("Browser.resetPermissions")
    @created_objects = []
    @sender = @user = create_user("in-app-sender@example.com", "Ada Sender")
    @organization = create_organization("In-app Org")
    @launch = create_channel("launch")
    @design = create_channel("design")
    @user = create_user("in-app-member@example.com", "Bea Browser")
    OrganizationMembership.create!(user: @user, organization: @organization, role: "member")
    [ @launch, @design ].each do |channel|
      ChannelMembership.find_or_create_by!(user: @user, channel: channel)
      ChannelMembership.find_or_create_by!(user: @sender, channel: channel)
    end
    @dm = Channel.find_or_create_dm([ @sender.id, @user.id ], @organization)
    @created_objects << @dm
    @root = post(@launch, "Release notes?", user: @user)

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
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    super
  end

  test "on a phone's sidebar screen a hidden tab shows posts, mentions, DMs and thread replies" do
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844,
      deviceScaleFactor: 3, mobile: true)
    log_in_as(@user)
    await_cable_subscription { visit organization_path(@organization) }
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "launch"
    execute_script("window.__hidden = true")

    post(@launch, "Shipping today")
    assert_shown title: "New message in launch", tag: "channel-#{@launch.id}"

    mention = post(@design, "#{MENTION} can you look?")
    assert_shown tag: "mention-#{mention.id}", title: /mentioned you in design/

    post(@dm, "Got a minute?")
    assert_shown title: "Ada Sender", tag: "channel-#{@dm.id}"

    reply("After lunch")
    assert_shown title: "New comment on thread in launch", tag: "thread-#{@root.id}"
  end

  test "Unreads in a hidden tab shows one" do
    log_in_as(@user)
    await_cable_subscription { visit "/organizations/#{@organization.id}/unreads" }
    execute_script("window.__hidden = true")

    post(@launch, "Shipping today")

    assert_shown title: "New message in launch", tag: "channel-#{@launch.id}"
  end

  test "in a channel, none for that channel and one for another" do
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @design) }
    assert_selector "main", style: { transform: "none" }
    execute_script("window.__hidden = true")

    post(@design, "Here in design")
    assert_text "Here in design"
    post(@launch, "Over in launch")

    assert_shown title: "New message in launch", tag: "channel-#{@launch.id}"
    sleep 0.5
    assert_equal [ "channel-#{@launch.id}" ], shown.map { |n| n["tag"] }
  end

  # A background tab of the author, as their second device: what they post or
  # reply elsewhere, in their own thread, also sent to the channel or sent
  # later, never notifies them. Someone else's reply then does, so the tab was
  # listening all along (PCORE-852).
  test "a hidden tab shows none for the user's own posts and replies from another device" do
    log_in_as(@user)
    await_cable_subscription { visit organization_path(@organization) }
    assert_selector "nav[aria-label='Channels and direct messages'] a", text: "launch"
    execute_script("window.__hidden = true")

    post(@launch, "My own post", user: @user)
    reply("My reply to myself", user: @user)
    reply("Mine, also in #launch", user: @user, also_in_channel: true)
    ScheduledMessage.create!(user: @user, channel: @launch, thread_root: @root,
      content: "<div>Mine, sent later</div>", send_at: 1.minute.from_now)
    travel(2.minutes) { SendScheduledMessagesJob.perform_now }
    reply("From Ada")

    assert_shown title: "New comment on thread in launch", tag: "thread-#{@root.id}"
    sleep 0.5
    assert_equal [ "New comment on thread in launch" ], shown.map { |n| n["title"] }
  end

  private

  def post(channel, text, user: @sender)
    MessageCreationService.create(params: { content: "<div>#{text}</div>" },
      user: user, channel: channel, organization: @organization)
  end

  def reply(text, user: @sender, also_in_channel: false)
    ThreadReplyService.create(message: Message.new(content: "<div>#{text}</div>", also_in_channel: also_in_channel), user: user,
      channel: @launch, root_message: @root, organization: @organization)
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
