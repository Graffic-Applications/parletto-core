require "application_system_test_case"

# The snags a new team hit in its first hour (PCORE-526): picking a
# teammate by typing their name and pressing Enter, as in Slack, both when
# adding people to a new channel and when starting a DM; the new DM's Send
# button inside a phone's screen; and Safari on an iPhone saying how to get
# notifications (the Home Screen app) instead of "not supported".
class FirstHourOnboardingTest < ApplicationSystemTestCase
  IPHONE_WIDTH = 390

  def setup
    @created_objects = []
    @user = create_user("first-hour-owner@example.com", "Ada Owner")
    @organization = create_organization("First Hour Org")
    @bo = create_user("first-hour-bo@example.com", "Bo Teammate")
    OrganizationMembership.create!(user: @bo, organization: @organization, role: "member")
  end

  def teardown
    if @ios_script
      page.driver.browser.execute_cdp("Page.removeScriptToEvaluateOnNewDocument", identifier: @ios_script)
    end
    page.driver.browser.execute_cdp("Emulation.clearDeviceMetricsOverride")
    super
  end

  test "a new channel's Add People picks the typed name on Enter and adds them" do
    log_in_as(@user)
    visit organization_organization_new_channel_path(@organization)
    fill_in placeholder: "Search or type a new channel name…", with: "marketing"
    click_button "Create"

    within("[role=dialog]") do
      assert_text "Add People to Channel"
      # Nobody picked: Add People adds no one, so it can't be pressed
      assert_button "Add People", disabled: true
      field = find_field(placeholder: "Type a name…")
      field.fill_in with: "Bo"
      assert_selector "[aria-label='People and bots to add'] button[aria-current='true']", text: "Bo Teammate"
      field.send_keys :enter
      assert_selector "span", text: "Bo Teammate"
      assert_equal "", field.value
      click_button "Add People"
    end

    channel = @organization.channels.find_by!(name: "marketing")
    assert_current_path organization_organization_channel_path(@organization, channel)
    assert channel.channel_memberships.exists?(user: @bo), "Bo was not added"
  end

  test "a new DM lists people on focus, Enter picks the match, and the message starts the DM" do
    log_in_as(@bo)
    visit organization_organization_new_dm_path(@organization)

    # Before typing anything: everyone they can message
    within("[aria-label='People to message']") { assert_button "Ada Owner" }

    find_field(placeholder: "Type a name…").send_keys "ada", :enter
    assert_selector "span", text: "Ada Owner"
    assert_no_selector "[aria-label='People to message']"

    send_first_dm("Hi Ada, quick question")
  end

  test "on an iPhone-width screen the new DM's Send button is inside the screen" do
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
    log_in_as(@bo)
    visit organization_organization_new_dm_path(@organization)
    find_field(placeholder: "Type a name…").send_keys "ada", :enter
    assert_selector "span", text: "Ada Owner"

    send_button = find("button[aria-label='Send message']")
    right = page.evaluate_script("arguments[0].getBoundingClientRect().right", send_button)
    assert_operator right, :<=, IPHONE_WIDTH
    width = page.evaluate_script("document.documentElement.scrollWidth")
    assert_operator width, :<=, IPHONE_WIDTH

    send_first_dm("Hello from my phone", phone: true)
  end

  test "Safari on an iPhone says to add Parletto to the Home Screen for notifications" do
    page.driver.browser.execute_cdp("Emulation.setDeviceMetricsOverride", width: IPHONE_WIDTH, height: 844,
      deviceScaleFactor: 3, mobile: true)
    # Safari in a tab on iOS: navigator.standalone false, a touch screen,
    # and no Notification or PushManager outside the Home Screen app
    @ios_script = page.driver.browser.execute_cdp("Page.addScriptToEvaluateOnNewDocument", source: <<~JS)["identifier"]
      Object.defineProperty(Navigator.prototype, "standalone", { get: () => false, configurable: true });
      Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => 5, configurable: true });
      delete window.Notification;
      delete window.PushManager;
    JS
    log_in_as(@bo)
    visit organization_path(@organization)

    within("section[data-home-screen-hint]") do
      assert_text "Get notifications on this phone"
      assert_text "then Add to Home Screen"
      assert_no_button "Turn on"
    end

    visit user_settings_notifications_path
    assert_text "On an iPhone or iPad, notifications work in the Home Screen app"
    assert_no_text "Your browser does not support notifications."

    visit organization_path(@organization)
    within("section[data-home-screen-hint]") { click_button "Got it" }
    assert_no_selector "section[data-home-screen-hint]"
    visit organization_path(@organization)
    assert_link "Home"
    assert_no_selector "section[data-home-screen-hint]"
  end

  private

  # Enter sends on a desktop; on a phone Enter is a new line and Send sends
  def send_first_dm(text, phone: false)
    editor = find("trix-editor")
    editor.click
    if phone
      editor.send_keys text
      find("button[aria-label='Send message']").click
    else
      editor.send_keys text, :enter
    end

    # Sending creates the DM and opens it
    assert_current_path %r{\A/organizations/#{@organization.id}/channels/\d+\z}
    message = Message.find_by!(user: @bo, channel: Channel.where(organization: @organization))
    assert_includes message.content.to_plain_text, text
    assert message.channel.channel_memberships.exists?(user: @user), "the DM doesn't include Ada"
    assert_current_path organization_organization_channel_path(@organization, message.channel)
    assert_selector "[data-message-id='#{message.id}']", text: text
  end
end
