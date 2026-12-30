require "application_system_test_case"

# "New section" in the Channels header menu adds a section of the
# user's own, a row's "Move to section..." files the channel there, and both
# survive a reload, collapsed state included. On a phone the menus and the
# section toggle are finger-sized.
class SidebarSectionsSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("sections-system@example.com", "Section Sorter")
    @organization = create_organization("Sections Org")
    @other = create_user("sections-sender@example.com", "Sender")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @launch, @lobby = %w[launch-room lobby-room].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    countdown = Message.create!(user: @other, channel: @launch, content: "<div>Countdown</div>")
    # Mentioning the user, so the row has a number (PCORE-479)
    Mention.create!(message: countdown, user: @user)
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  def section(title)
    find(:xpath, "//nav//div[div/div[#{heading(title)}]]")
  end

  def heading(title)
    "contains(@class, 'uppercase') and normalize-space()='#{title}'"
  end

  # The title is shown uppercase, so match it in the DOM, not as visible text
  def custom_section(name)
    find(:xpath, "//nav//div[@data-custom-sidebar-section][.//span[#{heading(name)}]]")
  end

  def section_toggle(name, expanded:)
    custom_section(name).find(:xpath, ".//button[@aria-expanded='#{expanded}'][span[#{heading(name)}]]")
  end

  def channel_link(channel)
    find("nav a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  def new_section(name)
    find("button[aria-label='Channel options']").click
    within("[data-sidebar-row-menu]") { click_button "New section" }
    within("[role='dialog']") do
      fill_in "Section name", with: name
      click_button "Create"
    end
    assert_no_selector "[role='dialog']"
  end

  test "create a section, move a channel in, reload, collapse from the keyboard and reload again" do
    visit organization_organization_channel_path(@organization, @lobby)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    new_section("Launches")
    within(custom_section("Launches")) do
      assert_text "Use “Move to section...” in a channel’s menu to add it here."
    end

    channel_link(@launch).right_click
    within("[data-sidebar-row-menu]") { click_button "Move to section..." }
    within("[role='dialog']") do
      assert_text "Move launch-room to a section"
      click_button "Launches"
    end

    within(custom_section("Launches")) { assert_link text: /launch-room\s*1/ }
    within(section("Channels")) { assert_no_link "launch-room" }
    section_record = @user.sidebar_sections.sole
    assert_eventually { assert_equal section_record.id, @user.channel_memberships.find_by(channel: @launch).sidebar_section_id }

    visit organization_organization_channel_path(@organization, @lobby)
    assert_selector "main", style: { transform: "none" }
    within(custom_section("Launches")) { assert_link text: /launch-room\s*1/ }
    within(section("Channels")) do
      assert_link "lobby-room"
      assert_no_link "launch-room"
    end

    # Keyboard: the section title is a button that collapses it
    section_toggle("Launches", expanded: true).send_keys(:enter)
    # Collapsed, the header carries the section's unread count
    within(section_toggle("Launches", expanded: false)) { assert_selector "span.rounded-full", text: "1" }
    within(custom_section("Launches")) { assert_no_link "launch-room" }
    assert_eventually { assert_predicate section_record.reload, :collapsed }

    visit organization_organization_channel_path(@organization, @lobby)
    assert_selector "main", style: { transform: "none" }
    section_toggle("Launches", expanded: false)
    within(custom_section("Launches")) { assert_no_link "launch-room" }

    # Deleting it puts the channel back under Channels
    custom_section("Launches").find("button[aria-label='Launches section options']").click
    within("[data-sidebar-row-menu]") { click_button "Delete section" }
    within("[role='dialog']") { click_button "Delete section" }
    assert_no_selector "[data-custom-sidebar-section]"
    within(section("Channels")) { assert_link text: /launch-room\s*1/ }
    assert_nil @user.channel_memberships.find_by(channel: @launch).reload.sidebar_section_id
  end

  test "on a phone the Channel options menu and the section toggle are finger-sized" do
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_root_path(@organization)
    assert_no_selector "main"
    # Catch up only shows once the unread counts arrive over the cable, and
    # pushes the Channels header down a row; a click at the old place lands
    # on the row above and the menu never opens
    within("nav[aria-label='Channels and direct messages']") { assert_link "Catch up" }
    wait_until_still(find("button[aria-label='Channel options']"))

    new_section("Later")
    toggle = section_toggle("Later", expanded: true)
    options = custom_section("Later").find("button[aria-label='Later section options']")
    [ toggle, options, find("button[aria-label='Channel options']") ].each do |button|
      height = page.evaluate_script("arguments[0].getBoundingClientRect().height", button)
      assert_operator height, :>=, 44
    end

    toggle.click
    section_toggle("Later", expanded: false)
  end

  private

  # The sidebar shows a move or a collapse at once and saves it in the
  # background, so the row can lag the page; retries the assertion until
  # the request has landed or Capybara's wait runs out
  def assert_eventually
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + Capybara.default_max_wait_time
    begin
      yield
    rescue Minitest::Assertion
      raise if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
      sleep 0.05
      retry
    end
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
