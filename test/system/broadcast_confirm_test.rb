require "application_system_test_case"

# @channel or @here in a channel of more than five asks "Notify N people?"
# before it is sent, as Slack does; small channels and DMs just send
# (PCORE-905).
class BroadcastConfirmTest < ApplicationSystemTestCase
  ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 " \
               "(KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36".freeze

  def setup
    @created_objects = []
    @user = create_user("broadcast-confirm@example.com", "Broadcast Author")
    @organization = create_organization("Broadcast Org")
    @others = (1..5).map do |i|
      other = create_user("broadcast-other-#{i}@example.com", "Broadcast Other #{i}")
      OrganizationMembership.create!(user: other, organization: @organization, role: "member")
      other
    end
    @channel = create_channel("all-hands")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @others.each { |other| ChannelMembership.find_or_create_by!(user: other, channel: @channel) }
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "@channel in a channel of six asks first, and Send posts it once" do
    open_channel(@channel)
    composer.send_keys("@channel hi", :enter)

    within("[role='dialog']") do
      assert_text "Notify 5 people?"
      assert_text "@channel in #all-hands notifies every member who has not muted the channel."
      # Send is focused: Enter confirms
      assert_selector "button:focus", text: "Send"
    end
    send_keys(:enter)

    assert_no_selector "[role='dialog']"
    within("#messages") { assert_text "hi" }
    assert_equal 1, @channel.messages.where(user: @user).count
    assert_equal 5, @channel.messages.where(user: @user).last.mentions.count
  end

  test "Cancel keeps the message in the composer" do
    open_channel(@channel)
    composer.send_keys("@here standup?", :enter)

    within("[role='dialog']") do
      assert_text "Notify everyone who is active?"
      click_on "Cancel"
    end

    assert_no_selector "[role='dialog']"
    assert_selector "trix-editor[aria-label^='Message']", text: "@here standup?"
    assert_equal 0, @channel.messages.where(user: @user).count
  end

  test "Esc keeps the message too" do
    open_channel(@channel)
    composer.send_keys("@channel lunch", :enter)
    assert_selector "[role='dialog']", text: "Notify 5 people?"
    send_keys(:escape)

    assert_no_selector "[role='dialog']"
    assert_selector "trix-editor[aria-label^='Message']", text: "@channel lunch"
    assert_equal 0, @channel.messages.where(user: @user).count
  end

  test "a channel of three sends without asking" do
    small = create_channel("small-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: small)
    @others.first(2).each { |other| ChannelMembership.find_or_create_by!(user: other, channel: small) }

    open_channel(small)
    composer.send_keys("@channel hi", :enter)

    within("#messages") { assert_text "hi" }
    assert_no_selector "[role='dialog']"
    assert_equal 1, small.messages.where(user: @user).count
  end

  test "a DM sends without asking" do
    dm = Channel.find_or_create_dm([ @user.id, @others.first.id ], @organization)
    @created_objects << dm

    open_channel(dm)
    composer.send_keys("@channel hi", :enter)

    within("#messages") { assert_text "hi" }
    assert_no_selector "[role='dialog']"
    assert_equal 1, dm.messages.where(user: @user).count
  end

  test "on a 390px phone the dialog shows above the composer and Send posts it" do
    cdp("Emulation.setUserAgentOverride", userAgent: ANDROID_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    open_channel(@channel)
    composer.send_keys("@channel phone hi")
    find("[data-trix-send-button]").click

    dialog = find("[role='dialog']", text: "Notify 5 people?")
    rect = page.evaluate_script(<<~JS)
      (() => {
        const r = document.querySelector("[role='dialog']").getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      })()
    JS
    assert_operator rect["top"], :>=, 0
    assert_operator rect["bottom"], :<=, 844
    assert_operator rect["left"], :>=, 0
    assert_operator rect["right"], :<=, 390
    within(dialog) { click_on "Send" }

    assert_no_selector "[role='dialog']"
    within("#messages") { assert_text "phone hi" }
    assert_equal 1, @channel.messages.where(user: @user).count
  end

  test "a thread reply asks too" do
    root = MessageCreationService.create(params: { content: "<div>Release checklist</div>" },
      user: @others.first, channel: @channel, organization: @organization)
    visit organization_organization_channel_thread_path(@organization, @channel, root)
    assert_selector "main", style: { transform: "none" }
    reply = find("trix-editor[aria-label='Reply in thread']")
    reply.click
    reply.send_keys("@channel shipped", :enter)

    within("[role='dialog']") do
      assert_text "Notify 5 people?"
      click_on "Send"
    end

    # The pending row shows the text before the POST is saved; the saved one has an id
    within("[aria-label='Thread']") { assert_selector "[data-message-id]", text: "shipped" }
    assert_equal 1, Message.where(thread_root_id: root.id, user: @user).count
  end

  test "Send later asks once, before it schedules" do
    open_channel(@channel)
    composer.send_keys("@channel tomorrow's plan")
    click_button "Send later"
    find("[role='menuitem']", text: "In 1 hour").click
    composer.send_keys(:enter)

    within("[role='dialog']") do
      assert_text "Notify 5 people?"
      click_on "Send"
    end

    assert_selector "[data-sonner-toast]", text: "Scheduled for"
    assert_equal 1, ScheduledMessage.where(user: @user, channel: @channel).count
    assert_equal 0, @channel.messages.where(user: @user).count
  end

  test "an edit asks only when it adds the keyword" do
    message = MessageCreationService.create(params: { content: "<div>Lunch at noon</div>" },
      user: @user, channel: @channel, organization: @organization)
    open_channel(@channel)
    assert_selector "[data-message-id='#{message.id}']"
    # ArrowUp in the empty composer edits the last message
    composer.send_keys(:up)
    editor = find("trix-editor[aria-label='Edit message']", text: "Lunch at noon")
    editor.send_keys(:end, " @here")
    click_on "Save"

    within("[role='dialog']", text: "Notify everyone who is active?") { click_on "Send" }

    assert_no_selector "[role='dialog']"
    assert_includes message.reload.content.to_plain_text, "@here"
  end

  private

  def open_channel(channel)
    visit organization_organization_channel_path(@organization, channel)
    # The desktop channel pane slides in; click the composer once it is still
    assert_selector "main", style: { transform: "none" }
    composer.click
  end

  def composer
    find("trix-editor[aria-label^='Message']")
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
