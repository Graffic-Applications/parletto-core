require "application_system_test_case"

# PCORE-757: on a phone the top bar's bell is Activity, as in Slack. Its
# number is the unread mention plus the thread with a new reply; it opens a
# page with the thread reply, the mention and the reaction newest first, and
# a row opens the thread on the new reply.
class ActivityBellSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("activity-bell-ada@example.com", "Ada Author")
    @other = create_user("activity-bell-bo@example.com", "Bo Busy")
    @organization = create_organization("Activity Bell Org")
    @created_objects << OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("launch-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel).update!(last_read_at: 1.hour.ago)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)

    mine = Message.create!(user: @user, channel: @channel, content: "<div>Release notes are up</div>",
      created_at: 10.minutes.ago)
    Reaction.create!(message: mine, user: @other, emoji: "🎉", created_at: 5.minutes.ago)
    mention = Message.create!(user: @other, channel: @channel, content: "<div>Ada, can you check?</div>",
      created_at: 3.minutes.ago)
    Mention.create!(message: mention, user: @user, created_at: 3.minutes.ago)

    @root = MessageCreationService.create(params: { content: "<div>Who reviews the release?</div>" },
      user: @user, channel: @channel, organization: @organization)
    @root.update_columns(created_at: 20.minutes.ago)
    ChannelMembership.find_by!(user: @user, channel: @channel).update!(last_read_at: 15.minutes.ago)
    @reply = Message.new(content: "<div>I can, after lunch</div>")
    ThreadReplyService.create(message: @reply, user: @other, channel: @channel, root_message: @root,
      organization: @organization)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "the bell counts the mention and the thread, and Activity lists them with the reaction" do
    emulate_phone
    visit organization_organization_root_path(@organization)
    bell = find("[data-mobile-org-menu] a[data-inbox-bell]")
    assert_selector "[data-mobile-org-menu] a[data-inbox-bell] [data-inbox-unread-count]", text: "2"
    assert_equal "Activity, 2 unread", bell["aria-label"]

    bell.click
    assert_current_path "/organizations/#{@organization.id}/activity"
    assert_selector "[data-activity-kind]", count: 3
    assert_equal %w[thread mention reaction], all("[data-activity-kind]").map { |row| row["data-activity-kind"] }
    assert_no_selector "[data-inbox-notification]"
    within(find("[data-activity-kind='thread']")) do
      assert_text "Bo Busy"
      assert_text "replied in a thread in"
      assert_text "I can, after lunch"
      assert_text "1 new reply"
    end
    assert_selector "[data-activity-kind='mention']", text: "Ada, can you check?"
    assert_selector "[data-activity-kind='reaction']", text: "🎉"

    find("[data-activity-kind='thread']").click
    assert_current_path(%r{/channels/#{@channel.id}/threads/#{@root.id}\?message=#{@reply.id}\z})
    assert_selector "[data-message-id='#{@reply.id}']", text: "I can, after lunch"
  end

  # PCORE-881: the chips under the title narrow Activity to one kind, and the
  # choice is still there after a reload
  test "a filter chip narrows Activity and is kept on the device" do
    emulate_phone
    visit "/organizations/#{@organization.id}/activity"
    assert_selector "[data-activity-kind]", count: 3
    assert_selector "[role='tab'][aria-selected='true']", text: "All"
    chips = find("[data-activity-filters]")
    assert_equal "auto", page.evaluate_script("getComputedStyle(arguments[0]).overflowX", chips)
    assert_operator page.evaluate_script("arguments[0].getBoundingClientRect().height",
      find("[data-activity-filter='mentions']")), :>=, 44

    find("[data-activity-filter='mentions']").click
    assert_selector "[role='tab'][aria-selected='true']", text: "Mentions"
    assert_selector "[data-activity-kind]", count: 1
    assert_selector "[data-activity-kind='mention']", text: "Ada, can you check?"

    visit "/organizations/#{@organization.id}/activity"
    assert_selector "[role='tab'][aria-selected='true']", text: "Mentions"
    assert_selector "[data-activity-kind='mention']"
    assert_selector "[data-activity-kind]", count: 1

    find("[data-activity-filter='threads']").click
    assert_selector "[data-activity-kind='thread']", text: "I can, after lunch"
    assert_selector "[data-activity-kind]", count: 1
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
