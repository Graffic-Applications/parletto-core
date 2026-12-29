require "application_system_test_case"

# A muted channel or DM is dimmed in the sidebar and listed after the
# unmuted ones in its section, as in Slack (PCORE-841). Mute and Unmute
# are in the row's menu; the row moves at once and stays put after a
# reload. The phone's long-press sheet is in SidebarLongPressSheetTest.
class SidebarMutedRowsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("muted-rows@example.com", "Muted Rows")
    @other = create_user("muted-rows-other@example.com", "Zed Other")
    @organization = create_organization("Muted Rows Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @alpha, @beta, @gamma = %w[alpha-room beta-room gamma-room].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel)
      channel
    end
    ChannelMembership.find_by!(user: @user, channel: @gamma).update!(notification_level: "muted")
    @dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    log_in_as(@user)
  end

  test "mute and unmute from the row menu, on a channel and a DM" do
    visit organization_organization_channel_path(@organization, @beta)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    # A-Z ignoring case, on SQLite and PostgreSQL alike (PCORE-856)
    assert_names "Channels", %w[alpha-room beta-room General gamma-room]
    assert_muted "gamma-room"
    assert_not_muted "alpha-room"

    row("alpha-room").right_click
    within("[data-sidebar-row-menu]") { click_button "Mute channel" }
    assert_names "Channels", %w[beta-room General alpha-room gamma-room]
    assert_muted "alpha-room"
    assert_text "Channel muted"
    assert_equal "muted", membership(@alpha).reload.notification_level

    # The open channel moves too, and stays listed
    row("beta-room").right_click
    within("[data-sidebar-row-menu]") { click_button "Mute channel" }
    # All three muted now: their own A-Z order
    assert_names "Channels", %w[General alpha-room beta-room gamma-room]
    assert_selector "nav a[aria-current='page'][data-sidebar-muted]", text: "beta-room"

    visit current_path
    assert_selector "main", style: { transform: "none" }
    assert_muted "alpha-room"

    row("gamma-room").right_click
    within("[data-sidebar-row-menu]") { click_button "Unmute channel" }
    assert_not_muted "gamma-room"
    assert_names "Channels", %w[gamma-room General alpha-room beta-room]
    assert_equal "all", membership(@gamma).reload.notification_level

    # A DM
    row("Zed Other").right_click
    within("[data-sidebar-row-menu]") { click_button "Mute conversation" }
    assert_muted "Zed Other"
    assert_equal "muted", membership(@dm).reload.notification_level
    row("Zed Other").right_click
    within("[data-sidebar-row-menu]") { click_button "Unmute conversation" }
    assert_not_muted "Zed Other"
  end

  private

  def membership(channel)
    ChannelMembership.find_by!(user: @user, channel: channel)
  end

  def section(title)
    find(:xpath, "//nav//div[div/div[contains(@class, 'uppercase') and normalize-space()='#{title}']]")
  end

  # The names in a section, top to bottom, waiting for them to match
  def assert_names(title, expected)
    names = nil
    Timeout.timeout(Capybara.default_max_wait_time) do
      loop do
        names = section(title).all("[data-sidebar-label]", wait: false).map(&:text)
        break if names == expected

        sleep 0.1
      end
    end
  rescue Timeout::Error
    assert_equal expected, names
  end

  def row(name)
    find(:xpath, "//nav//a[@data-sidebar-row][.//*[@data-sidebar-label and normalize-space()='#{name}']]")
  end

  def assert_muted(name)
    assert_selector :xpath, "//nav//a[@data-sidebar-muted][.//*[@data-sidebar-label and contains(@class, 'text-gray-500') and normalize-space()='#{name}']]"
  end

  def assert_not_muted(name)
    assert_selector :xpath, "//nav//a[not(@data-sidebar-muted)][.//*[@data-sidebar-label and normalize-space()='#{name}']]"
  end
end
