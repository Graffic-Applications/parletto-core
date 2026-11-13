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

    fill_in "Search (in:, from:)", with: "offsite"

    within("[aria-label='Search results']") do
      assert_text "Kickoff agenda for the offsite"
      click_on "Offsite moved to Thursday"
    end

    assert_current_path organization_organization_channel_thread_path(@organization, @channel, @root, message: @reply.id)
    assert_no_selector "[aria-label='Search results']"
    assert_text "Offsite moved to Thursday"
  end

  test "opening a top-level message opens its channel" do
    visit organization_organization_root_path(@organization)

    fill_in "Search (in:, from:)", with: "kickoff"
    within("[aria-label='Search results']") { click_on "Kickoff agenda for the offsite" }

    assert_current_path organization_organization_channel_path(@organization, @channel, message: @root.id)
    within("#messages") { assert_text "Kickoff agenda for the offsite" }
  end

  # PCORE-173: on a phone the org home shows only the sidebar, and opening a
  # result used to change the URL while the sidebar stayed on screen.
  test "on a phone, opening a result from a freshly loaded org home slides the channel in" do
    emulate_phone
    visit organization_organization_root_path(@organization)
    assert_no_selector "main"

    fill_in "Search (in:, from:)", with: "kickoff"
    within("[aria-label='Search results']") { click_on "Kickoff agenda for the offsite" }

    assert_current_path organization_organization_channel_path(@organization, @channel, message: @root.id)
    within("main #messages") do
      assert_selector "[data-message-id='#{@root.id}'][data-link-highlight]", text: "Kickoff agenda for the offsite"
    end
  ensure
    clear_phone_emulation
  end

  # PCORE-200
  def filter_fixture
    @general = @organization.channels.find_by!(name: "General")
    ChannelMembership.find_or_create_by!(user: @user, channel: @general)
    Message.create!(user: @user, channel: @general, content: "<div>hello from general</div>")
    Message.create!(user: @user, channel: @channel, content: "<div>hello from the room</div>")
  end

  test "an in: filter shows as a chip, and removing it searches every channel again" do
    filter_fixture
    visit organization_organization_root_path(@organization)
    assert_selector "main", style: { transform: "none" }

    fill_in "Search (in:, from:)", with: "in:general hello"

    within("[aria-label='Search results']") do
      within("[aria-label='Search filters']") { assert_text "in #General" }
      assert_text "hello from general"
      assert_no_text "hello from the room"

      find("button[aria-label='Remove filter in #General']").click

      assert_text "hello from the room"
      assert_text "hello from general"
      assert_no_selector "[aria-label='Search filters']"
    end
    assert_field "Search (in:, from:)", with: "hello"
  end

  test "Search in this channel from the channel header fills in the search box" do
    filter_fixture
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "main", style: { transform: "none" }

    find("button[aria-label='Channel actions']").click
    click_on "Search in this channel"

    assert_field "Search (in:, from:)", with: "in:General ", focused: true
    within("[aria-label='Search results']") do
      within("[aria-label='Search filters']") { assert_text "in #General" }
      assert_text "hello from general"
      assert_no_text "hello from the room"
    end
  end

  test "on a phone, Search in this channel goes back to the sidebar with the box filled in" do
    filter_fixture
    emulate_phone
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "main", style: { transform: "none" }

    find("button[aria-label='Channel actions']").click
    click_on "Search in this channel"

    assert_current_path organization_organization_root_path(@organization)
    assert_no_selector "main"
    assert_field "Search (in:, from:)", with: "in:General ", focused: true
    within("[aria-label='Search results']") { assert_text "hello from general" }
  ensure
    clear_phone_emulation
  end

  # PCORE-419
  def directory_fixture
    @mine = Channel.create!(name: "zephyr-private", organization: @organization, created_by: @user, kind: :private_channel)
    @hidden = Channel.create!(name: "zephyr-hidden", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects.push(@mine, @hidden)
    ChannelMembership.find_or_create_by!(user: @user, channel: @mine)
    @colleague = create_user("search-system-zephyr@example.com", "Zephyr Ziegler")
    OrganizationMembership.create!(user: @colleague, organization: @organization, role: "member")
  end

  test "the box lists channels and people, and picking one opens it" do
    directory_fixture
    visit organization_organization_root_path(@organization)
    assert_selector "main", style: { transform: "none" }

    fill_in "Search (in:, from:)", with: "zephyr"
    within("[aria-label='Search results']") do
      within("ul[aria-label='People']") { assert_text "Zephyr Ziegler" }
      within("ul[aria-label='Channels']") do
        assert_no_text "zephyr-hidden"
        click_on "zephyr-private"
      end
    end

    assert_current_path organization_organization_channel_path(@organization, @mine)
    assert_no_selector "[aria-label='Search results']"

    fill_in "Search (in:, from:)", with: "ziegler"
    within("ul[aria-label='People']") { click_on "Zephyr Ziegler" }

    assert_no_current_path organization_organization_channel_path(@organization, @mine)
    assert_current_path %r{/organizations/#{@organization.id}/channels/\d+\z}
    dm = Channel.find(current_path[/\d+\z/])
    @created_objects << dm
    assert dm.dm?
    assert_equal [ @user.id, @colleague.id ].sort, dm.users.pluck(:id).sort
  end

  test "on a phone, picking a channel from the box slides it in" do
    directory_fixture
    emulate_phone
    visit organization_organization_root_path(@organization)
    assert_no_selector "main"

    fill_in "Search (in:, from:)", with: "zephyr"
    within("ul[aria-label='Channels']") { click_on "zephyr-private" }

    assert_current_path organization_organization_channel_path(@organization, @mine)
    assert_selector "main", style: { transform: "none" }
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

  # PCORE-205
  test "the focused box lists the filters, and has:link with a date narrows the matches" do
    linked = Message.create!(user: @user, channel: @channel, content: %(<div>Offsite venue <a href="https://example.com/venue">map</a></div>))
    visit organization_organization_root_path(@organization)

    find_field("Search (in:, from:)").click
    within("[aria-label='Search filters help']") do
      assert_text "has:link"
      assert_text "messages with a link"
      assert_text "in your DMs with someone"
    end

    fill_in "Search (in:, from:)", with: "offsite has:link after:2020-01-01"
    assert_no_selector "[aria-label='Search filters help']"
    within("[aria-label='Search results']") do
      within("[aria-label='Search filters']") do
        assert_text "has link"
        assert_text "after 2020-01-01"
      end
      assert_text "Offsite venue map"
      assert_no_text "Kickoff agenda for the offsite"
      assert_no_text "Offsite moved to Thursday"
    end
    assert linked.reload.has_link
  end
end
