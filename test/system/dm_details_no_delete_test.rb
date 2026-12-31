require "application_system_test_case"

# DM details never offer "Delete channel" (PCORE-854), not even to an
# organization owner: a DM has Close conversation instead. Delete appears
# once the owner's role loads, so each test first sees it on a channel and
# then moves to the DMs in the same page load.
class DmDetailsNoDeleteSystemTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("dm-no-delete-owner@example.com", "Olive Owner")
    @organization = create_organization("DM No Delete Org")
    @bruno = create_user("dm-no-delete-bruno@example.com", "Bruno Member")
    @carla = create_user("dm-no-delete-carla@example.com", "Carla Member")
    [ @bruno, @carla ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    @channel = create_channel("no-delete-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @dm = Channel.find_or_create_dm([ @user.id, @bruno.id ], @organization)
    @group_dm = Channel.find_or_create_dm([ @user.id, @bruno.id, @carla.id ], @organization)
    @created_objects.push(@dm, @group_dm)
    Message.create!(user: @bruno, channel: @dm, content: "<div>Just us</div>")
    Message.create!(user: @carla, channel: @group_dm, content: "<div>All three</div>")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "on a computer an owner's DM and group DM details have Close conversation and no Delete" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    owner_sees_delete_on_the_channel

    [ [ @dm, "Just us" ], [ @group_dm, "All three" ] ].each do |dm, text|
      sidebar.find(row(dm)).click
      assert_text text
      assert_no_delete_in_details
    end
  end

  test "on a phone an owner's DM and group DM details have Close conversation and no Delete" do
    emulate_phone
    visit organization_path(@organization)
    sidebar.find(row(@channel)).click
    assert_selector "main", style: { transform: "none" }
    owner_sees_delete_on_the_channel

    [ [ @dm, "Just us" ], [ @group_dm, "All three" ] ].each do |dm, text|
      page.go_back
      sidebar.find(row(dm)).click
      assert_text text
      assert_selector "main", style: { transform: "none" }
      assert_no_delete_in_details
    end
  end

  private

  def sidebar
    find("nav[aria-label='Channels and direct messages']")
  end

  def row(channel)
    "a[href='#{organization_organization_channel_path(@organization, channel)}']"
  end

  def owner_sees_delete_on_the_channel
    find("button[data-channel-details]").click
    within("[data-testid='channel-details']") { assert_button "Delete channel" }
    find("body").send_keys(:escape)
    assert_no_selector "[data-testid='channel-details']"
  end

  def assert_no_delete_in_details
    find("button[data-channel-details]").click
    within("[data-testid='channel-details']") do
      assert_button "Close conversation"
      assert_no_button "Delete channel"
      assert_no_text "Delete channel"
    end
    find("body").send_keys(:escape)
    assert_no_selector "[data-testid='channel-details']"
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
  end
end
