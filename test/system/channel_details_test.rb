require "application_system_test_case"

# The channel details (PCORE-725): the channel's name in the header opens
# About, Members, Pinned and Files tabs, and everything done to the channel.
# On a phone the header has only the name and Search, and the details fill
# the screen; a computer's header has the Messages / Canvas tabs too.
class ChannelDetailsSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390

  def setup
    @created_objects = []
    @user = create_user("channel-details@example.com", "Details Owner")
    @other = create_user("channel-details-other@example.com", "Details Teammate")
    @organization = create_organization("Channel Details Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("details-room")
    @channel.update!(description: "Where the details live")
    [ @user, @other ].each { |u| ChannelMembership.find_or_create_by!(user: u, channel: @channel) }
    blob = ActiveStorage::Blob.create_and_upload!(io: file_fixture("avatar.png").open, filename: "floor-plan.png",
      content_type: "image/png", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}")
    Message.create!(user: @other, channel: @channel,
      content: %(<div>The plan<action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment></div>))
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "on a 390px phone the name opens the details full screen: About, Files with the upload, Members" do
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "The plan"
    assert_selector "main", style: { transform: "none" }

    # The header: the name and Search; the rest is in the details
    assert_selector "main button[aria-label='Search']"
    assert_no_selector "button[aria-label='Channel actions']"
    assert_no_selector "[data-testid='channel-star']"
    assert_no_selector "button[aria-label^='Pinned messages']"
    # Under the name only the topic, no member count (PCORE-785). The owner
    # can edit it, so it is a button of its own (PCORE-822)
    assert_selector "button[data-testid='channel-topic']", exact_text: "Where the details live"
    assert_no_selector "button[data-channel-details] [data-testid='channel-topic']"
    assert_no_selector "button[data-channel-details]", text: "member"
    # Messages / Canvas keep their own row under the header (PCORE-780 is a
    # computer's only)
    tablist = find("[role='tablist'][aria-label='Channel views']")
    name = find("button[data-channel-details]")
    assert_operator tablist.rect.y, :>=, name.rect.y + name.rect.height
    assert_equal WIDTH, tablist.rect.width.round

    find("button[data-channel-details]", text: "details-room").click

    within("[role='dialog']") do
      assert_selector "[role='tab'][aria-selected='true']", text: "About"
      assert_text "Where the details live"
      assert_text "By Details Owner on"
      assert_text "2 members"
      assert_button "Notifications"
      assert_selector "button[role='switch']", text: "Mute channel"
      assert_button "Leave channel"
    end
    # It fills the screen
    assert_equal [ WIDTH, 844 ], page.evaluate_script(<<~JS)
      (() => { const r = document.querySelector("[role='dialog']").getBoundingClientRect();
               return [Math.round(r.width), Math.round(r.height)]; })()
    JS

    within("[role='dialog']") do
      find("[role='tab']", text: "Files").click
      within("[role='tabpanel']") do
        # An image opens in the viewer (PCORE-770), so a button, not a link
        assert_button "floor-plan.png"
        assert_text "Details Teammate"
      end

      find("[role='tab']", text: "Members").click
      within("ul[aria-label='Channel members']") do
        assert_text "Details Owner (you)"
        assert_text "Details Teammate"
      end
    end

    find("[role='dialog'] > button", text: "Close").click
    assert_no_selector "[role='dialog']"
    assert_operator page.evaluate_script("document.documentElement.scrollWidth"), :<=, WIDTH
  end

  # Slack mobile (PCORE-771): one Notifications row opens a bottom sheet of
  # levels; Mute is a switch of its own
  test "on a 390px phone Notifications opens a bottom sheet of levels, and Mute is its own switch" do
    membership = ChannelMembership.find_by!(user: @user, channel: @channel)
    emulate_phone
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "The plan"
    assert_selector "main", style: { transform: "none" }
    find("button[data-channel-details]", text: "details-room").click

    details = find("[data-testid='channel-details']")
    notifications = details.find("button[aria-haspopup='dialog']", text: "Notifications")
    assert_equal "All messages", details.find("[data-testid='channel-details-notification-level']").text
    notifications.click

    sheet = find("[data-testid='notification-level-sheet']")
    assert_equal [ "All messages", "Only mentions", "Nothing" ],
      sheet.all("[role='radio']").map { |radio| radio.text.lines.first.strip }
    sheet.assert_selector "[role='radio'][aria-checked='true']", text: "All messages"
    # A bottom sheet: full width, on the bottom edge
    assert_selector "[data-testid='notification-level-sheet']", style: { transform: "none" }
    assert_equal [ 0, WIDTH, 844 ], page.evaluate_script(<<~JS)
      (() => { const r = document.querySelector("[data-testid='notification-level-sheet']").getBoundingClientRect();
               return [Math.round(r.left), Math.round(r.width), Math.round(r.bottom)]; })()
    JS

    sheet.find("[role='radio']", text: "Nothing").click
    assert_no_selector "[data-testid='notification-level-sheet']"
    assert_text "Not notifying you of this channel"
    details.assert_selector "[data-testid='channel-details-notification-level']", text: "Nothing"
    assert_equal "nothing", membership.reload.notification_level

    mute = details.find("button[role='switch']", text: "Mute channel")
    assert_equal "false", mute["aria-checked"]
    mute.click
    assert_text "Channel muted"
    details.assert_selector "button[role='switch'][aria-checked='true']", text: "Mute channel"
    details.assert_selector "button[aria-haspopup='dialog'][disabled]", text: "Notifications"
    assert membership.reload.muted

    details.find("button[role='switch']", text: "Mute channel").click
    assert_text "Notifying you of all messages"
    details.assert_selector "button[role='switch'][aria-checked='false']", text: "Mute channel"
    details.assert_selector "[data-testid='channel-details-notification-level']", text: "All messages"
    assert_equal "all", membership.reload.notification_level
  end

  test "on a computer the header has the tabs where its menu was; the name opens the details as a panel, Escape closes it" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "The plan"
    assert_selector "main", style: { transform: "none" }
    assert_selector "[data-testid='channel-topic']", text: "Where the details live"
    # No menu of its own (PCORE-780): its actions are in the details
    assert_no_selector "button[aria-label='Channel actions']"
    assert_no_selector "[data-testid='channel-star']"
    assert_no_selector "button[aria-label^='Pinned messages']"
    # Messages / Canvas in the header row, on the same line as the name
    tablist = find("[role='tablist'][aria-label='Channel views']")
    name = find("button[data-channel-details]")
    assert_operator (tablist.rect.y + tablist.rect.height / 2 - (name.rect.y + name.rect.height / 2)).abs, :<, 4
    assert_selector "[role='tablist'][aria-label='Channel views']", count: 1

    find("button[data-channel-details]").click
    within("[role='dialog']") do
      assert_text "Where the details live"
      assert_button "Star"
      assert_button "Search in this channel"
      find("[role='tab']", text: "Pinned").click
      assert_text "Nothing is pinned yet"
    end
    width = page.evaluate_script("document.querySelector(\"[role='dialog']\").getBoundingClientRect().width")
    assert_operator width, :<=, 512

    find("body").send_keys(:escape)
    assert_no_selector "[role='dialog']"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: 844, deviceScaleFactor: 3, mobile: true)
  end
end
