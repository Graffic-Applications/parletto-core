require "application_system_test_case"

# PCORE-124: search from the sidebar, then open a result.
class MessageSearchSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("search-system@example.com", "Search System")
    @organization = create_organization("Search System Org")
    @channel = create_channel("search-system-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @root = Message.create!(user: @user, channel: @channel, content: "<div>Kickoff agenda for the offsite</div>")
    @reply = Message.create!(user: @user, channel: @channel, thread_root: @root, content: "<div>Offsite moved to Thursday</div>")
    log_in_as(@user)
  end

  test "searching lists matches and opening a reply opens its thread" do
    visit organization_organization_root_path(@organization)

    fill_in "Search messages", with: "offsite"

    within("[aria-label='Message search results']") do
      assert_text "Kickoff agenda for the offsite"
      click_on "Offsite moved to Thursday"
    end

    assert_current_path organization_organization_channel_thread_path(@organization, @channel, @root, message: @reply.id)
    assert_no_selector "[aria-label='Message search results']"
    assert_text "Offsite moved to Thursday"
  end

  test "opening a top-level message opens its channel" do
    visit organization_organization_root_path(@organization)

    fill_in "Search messages", with: "kickoff"
    within("[aria-label='Message search results']") { click_on "Kickoff agenda for the offsite" }

    assert_current_path organization_organization_channel_path(@organization, @channel, message: @root.id)
    within("#messages") { assert_text "Kickoff agenda for the offsite" }
  end

  # PCORE-173: on a phone the org home shows only the sidebar, and opening a
  # result used to change the URL while the sidebar stayed on screen.
  test "on a phone, opening a result from a freshly loaded org home slides the channel in" do
    emulate_phone
    visit organization_organization_root_path(@organization)
    assert_no_selector "main"

    fill_in "Search messages", with: "kickoff"
    within("[aria-label='Message search results']") { click_on "Kickoff agenda for the offsite" }

    assert_current_path organization_organization_channel_path(@organization, @channel, message: @root.id)
    within("main #messages") do
      assert_selector "[data-message-id='#{@root.id}'][data-link-highlight]", text: "Kickoff agenda for the offsite"
    end
  ensure
    clear_phone_emulation
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
  end

  def clear_phone_emulation
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
  end
end
