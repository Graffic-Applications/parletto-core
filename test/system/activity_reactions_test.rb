require "application_system_test_case"

# PCORE-686: on a phone, the Reactions filter of Your Mentions lists who
# reacted to your messages, with the emoji, channel and an excerpt, and a
# row opens the message.
class ActivityReactionsSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("activity-reactions-ada@example.com", "Ada Author")
    @reactor = create_user("activity-reactions-rex@example.com", "Rex Reactor")
    @organization = create_organization("Activity Reactions Org")
    @created_objects << OrganizationMembership.create!(user: @reactor, organization: @organization, role: "member")
    @channel = create_channel("launch-room")
    [ @user, @reactor ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    @message = Message.create!(user: @user, channel: @channel, content: "<div>Release notes are up</div>")
    Reaction.create!(message: @message, user: @reactor, emoji: "🎉")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "the Reactions filter lists a reaction to your message and opens it, on a phone" do
    emulate_phone
    visit "/organizations/#{@organization.id}/mentions"
    assert_text "No mentions yet"

    click_button "Reactions"
    assert_current_path "/organizations/#{@organization.id}/mentions?filter=reactions"
    row = find("a[data-activity-kind='reaction']")
    within(row) do
      assert_text "🎉"
      assert_text "Rex Reactor"
      assert_text "reacted to your message in"
      assert_text "#launch-room"
      assert_text "Release notes are up"
    end

    row.click
    assert_current_path(/\/channels\/#{@channel.id}\?message=#{@message.id}\z/)
    assert_selector "[data-message-id='#{@message.id}']", text: "Release notes are up"
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
  end
end
