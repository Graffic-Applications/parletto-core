require "application_system_test_case"

# The daily loop from the keyboard alone (PCORE-648): the channel switcher,
# Alt+Up/Down through the sidebar, Escape closing a thread with focus back
# where it was, the composer toolbar's pressed state, and no serious axe
# violations on the chat view.
class KeyboardNavigationTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("keyboard-nav@example.com", "Kira Keys")
    @organization = create_organization("Keyboard Org")
    @alpha = create_channel("aaa-alpha")
    @beta = create_channel("aab-beta")
    [ @alpha, @beta ].each { |channel| ChannelMembership.find_or_create_by!(user: @user, channel: channel) }
    @root = Message.create!(user: @user, channel: @alpha, content: "<div>Thread starter</div>")
    log_in_as(@user)
  end

  test "Ctrl+K, arrows and Enter open a channel; Escape goes back with focus in the composer" do
    open_channel(@alpha)

    active_element.send_keys([ :control, "k" ])
    input = find("input[role=combobox]")
    assert_equal input, page.active_element

    input.send_keys("aa")
    assert_selector "[role=option]", text: "aab-beta"
    # The first match is highlighted; Down moves to the next one
    until find("[role=option][aria-selected=true]").text.include?("aab-beta")
      input.send_keys(:down)
    end
    input.send_keys(:enter)

    assert_current_path organization_organization_channel_path(@organization, @beta)
    assert_composer_focused(@beta)

    active_element.send_keys([ :control, "k" ])
    find("input[role=combobox]").send_keys(:escape)

    assert_current_path organization_organization_channel_path(@organization, @beta)
    assert_composer_focused(@beta)
  end

  test "Alt+Down and Alt+Up open the sidebar row below and above" do
    open_channel(@alpha)
    assert_composer_focused(@alpha)

    active_element.send_keys([ :alt, :down ])
    assert_current_path organization_organization_channel_path(@organization, @beta)
    assert_composer_focused(@beta)

    active_element.send_keys([ :alt, :up ])
    assert_current_path organization_organization_channel_path(@organization, @alpha)
  end

  # PCORE-938: Slack's Alt+Shift+Down steps through the unread rows only
  test "Alt+Shift+Down opens the unread channels in sidebar order" do
    other = create_user("keyboard-nav-sender@example.com", "Sam Sender")
    OrganizationMembership.create!(user: other, organization: @organization, role: "member")
    gamma, delta = %w[aac-gamma aad-delta].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago, unread_count: 0)
      ChannelMembership.find_or_create_by!(user: other, channel: channel)
      Message.create!(user: other, channel: channel, content: "<div>Unread in #{name}</div>")
      channel
    end
    open_channel(@alpha)
    unreads = organization_organization_unreads_path(@organization)
    assert_selector "nav a[href='#{unreads}']", text: /Unreads\s*2/

    # aab-beta, the row below, has nothing unread
    active_element.send_keys([ :alt, :shift, :down ])
    assert_current_path organization_organization_channel_path(@organization, gamma)
    assert_composer_focused(gamma)

    active_element.send_keys([ :alt, :shift, :down ])
    assert_current_path organization_organization_channel_path(@organization, delta)
  end

  # PCORE-929: Slack's keys, Cmd on a Mac host and Ctrl elsewhere
  test "Mod+Shift+A opens Unreads, Mod+Shift+T Threads, and back returns to Unreads" do
    open_channel(@alpha)
    mac = evaluate_script("/mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform)")
    mod = mac ? :meta : :control

    # From the composer, which has the focus on an open channel
    active_element.send_keys([ mod, :shift, "a" ])
    assert_current_path organization_organization_unreads_path(@organization)

    active_element.send_keys([ mod, :shift, "t" ])
    assert_current_path organization_organization_threads_path(@organization)

    active_element.send_keys(mac ? [ :meta, "[" ] : [ :alt, :left ])
    assert_current_path organization_organization_unreads_path(@organization)
  end

  # PCORE-940
  test "Mod+Shift+L opens the channel browser and Mod+Shift+Y Set a status with its text focused" do
    open_channel(@alpha)
    mac = evaluate_script("/mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform)")
    mod = mac ? :meta : :control

    active_element.send_keys([ mod, :shift, "l" ])
    assert_current_path organization_organization_new_channel_path(@organization)
    input = find("input[role=combobox]")
    assert_equal input, page.active_element
    input.send_keys(:escape)
    assert_current_path organization_organization_channel_path(@organization, @alpha)
    assert_composer_focused(@alpha)

    active_element.send_keys([ mod, :shift, "y" ])
    assert_current_path "/user/settings/about"
    assert_selector "h2", text: "Set a status"
    assert_equal find("#status_text"), page.active_element
  end

  # PCORE-951
  test "Mod+, opens Preferences and Mod+Shift+E People, and back returns to the channel" do
    open_channel(@alpha)
    mac = evaluate_script("/mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform)")
    mod = mac ? :meta : :control
    back = mac ? [ :meta, "[" ] : [ :alt, :left ]

    active_element.send_keys([ mod, "," ])
    assert_current_path "/user/settings"
    # The settings pages are outside Layout, so Mod+[ there is the browser's
    # own back, which chromedriver's keys never trigger (PCORE-965)
    assert_field "Display Name"
    page.go_back
    assert_current_path organization_organization_channel_path(@organization, @alpha)
    assert_composer_focused(@alpha)

    active_element.send_keys([ mod, :shift, "e" ])
    assert_current_path "/organizations/#{@organization.id}/people"
    assert_field "Search people by name or title"
    active_element.send_keys(back)
    assert_current_path organization_organization_channel_path(@organization, @alpha)
  end

  # PCORE-949
  test "Mod+N opens New message with To: focused, and again starts a blank one" do
    bo = create_user("keyboard-nav-bo@example.com", "Bo Recipient")
    OrganizationMembership.create!(user: bo, organization: @organization, role: "member")
    ChannelMembership.find_or_create_by!(user: bo, channel: @alpha)
    open_channel(@alpha)
    mac = evaluate_script("/mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform)")
    mod = mac ? :meta : :control

    # From the composer
    active_element.send_keys([ mod, "n" ])
    assert_current_path organization_organization_new_dm_path(@organization)
    to = find("input[placeholder='Type a name…']")
    assert wait_until { page.active_element == to }, "To: has no focus"

    to.send_keys("Bo")
    find("[aria-label='People to message'] button", text: "Bo Recipient").click
    within(to.find(:xpath, "..")) { assert_text "Bo Recipient" }
    composer = find("trix-editor[input='message_content_new_dm']:not([contenteditable=false])")
    composer.click

    # The fallback where the browser keeps Mod+N, from the New message composer
    composer.send_keys([ mod, :alt, "n" ])
    within(to.find(:xpath, "..")) { assert_no_text "Bo Recipient" }
    assert wait_until { page.active_element == to }, "To: has no focus after Mod+Alt+N"
    assert_current_path organization_organization_new_dm_path(@organization)
  end

  test "Escape closes the thread and puts focus back on Reply in thread" do
    open_channel(@alpha)
    message = find("#messages [data-message-id='#{@root.id}']")
    message.hover
    reply_button = within(message) { find("button[aria-label='Reply in thread']") }
    reply_button.click

    reply_composer = find("trix-editor[input='thread_message_content_#{@root.id}']")
    assert wait_until { page.active_element == reply_composer }, "the reply composer has no focus"

    reply_composer.send_keys(:escape)

    assert_no_selector "trix-editor[input='thread_message_content_#{@root.id}']"
    assert_current_path organization_organization_channel_path(@organization, @alpha)
    assert_equal reply_button, page.active_element
  end

  test "Escape closes the send later menu and puts focus back on its button" do
    open_channel(@alpha)
    send_later = find("button[aria-label='Send later']")
    send_later.click
    assert_selector "[role=menu][aria-label='Send later']"

    page.active_element.send_keys(:escape)

    assert_no_selector "[role=menu][aria-label='Send later']"
    assert_equal send_later, page.active_element
  end

  test "the composer's toolbar buttons are named and say whether they're on" do
    open_channel(@alpha)
    bold = find("trix-toolbar button[aria-label='Bold']", visible: :all)
    assert_equal "false", bold["aria-pressed"]

    # Trix binds Cmd+B on macOS and Ctrl+B elsewhere
    modifier = RUBY_PLATFORM.include?("darwin") ? :meta : :control
    composer(@alpha).send_keys([ modifier, "b" ], "loud")
    assert_selector "trix-toolbar button[aria-label='Bold'][aria-pressed='true']", visible: :all
  end

  test "the chat view has no serious or critical axe violations" do
    open_channel(@alpha)
    assert_selector "#messages [data-message-id='#{@root.id}']"

    page.execute_script(Rails.root.join("node_modules/axe-core/axe.min.js").read)
    results = page.evaluate_async_script(<<~JS)
      const done = arguments[0];
      axe.run(document, { resultTypes: ["violations"] })
        .then((r) => done(r.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) }))))
        .catch((e) => done([{ id: "axe-error", impact: "critical", nodes: [String(e)] }]));
    JS

    assert_empty results, results.map { |v| "#{v['impact']} #{v['id']}: #{v['nodes'].join(', ')}" }.join("\n")
  end

  private

  def open_channel(channel)
    visit organization_organization_channel_path(@organization, channel)
    # The desktop pane slides in after a page load
    assert_selector "main", style: { transform: "none" }
    assert_composer_focused(channel)
  end

  def composer(channel)
    find("trix-editor[input='message_content_#{channel.id}']")
  end

  def assert_composer_focused(channel)
    editor = composer(channel)
    assert wait_until { page.active_element == editor }, "the composer of ##{channel.name} has no focus"
  end

  def active_element
    page.active_element
  end

  def wait_until(timeout: Capybara.default_max_wait_time)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + timeout
    loop do
      return true if yield
      return false if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.05
    end
  end
end
