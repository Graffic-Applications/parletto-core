require "application_system_test_case"

# On a phone a tap on a message's avatar or author name opens the person's
# profile as a sheet from the bottom, with Message one tap away (PCORE-766).
# On a computer the name opens the same card the avatar does.
class UserProfileSheetTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @olive = @user = create_user("sheet-olive@example.com", "Olive Owner")
    @bruno = create_user("sheet-bruno@example.com", "Bruno Member")
    @bruno.update!(title: "Field engineer", time_zone: "Asia/Tokyo")
    @organization = create_organization("Sheet Org")
    OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = Channel.create!(name: "sheet-room", kind: :public_channel, organization: @organization, created_by: @olive)
    [ @olive, @bruno ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    Message.create!(user: @bruno, channel: @channel, content: "<div>Hello from Bruno</div>")
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "on a phone the author's name opens the profile sheet, and Message opens the DM" do
    emulate_phone
    log_in_as(@olive)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Hello from Bruno"
    assert_selector "main", style: { transform: "none" }

    find("button[data-author-name]", text: "Bruno Member").click
    within("[data-user-profile-sheet]") do
      assert_selector "h3", text: "Bruno Member"
      assert_text "Field engineer"
      assert_text "local time"
      assert_button "Block"
      assert_button "Report"
      click_button "Message"
    end

    assert_no_selector "[data-user-profile-sheet]"
    assert_current_path %r{/organizations/#{@organization.id}/dms/new}
  end

  test "on a phone the avatar opens the sheet and the backdrop closes it" do
    emulate_phone
    log_in_as(@olive)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Hello from Bruno"
    assert_selector "main", style: { transform: "none" }

    find("div.w-9.h-9.cursor-pointer", text: "B").click
    assert_selector "[data-user-profile-sheet]", text: "Bruno Member"
    assert_no_text "Send direct message"
    sleep 0.4 # past the backdrop's guard against the opening tap
    page.execute_script("document.querySelector('[data-user-profile-sheet]').previousElementSibling.click()")
    assert_no_selector "[data-user-profile-sheet]"
  end

  test "on a computer the author's name opens the profile card" do
    log_in_as(@olive)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Hello from Bruno"

    find("button[data-author-name]", text: "Bruno Member").click
    assert_selector "[role=dialog][aria-label='Bruno Member']", text: "Send direct message"
    assert_no_selector "[data-user-profile-sheet]"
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
