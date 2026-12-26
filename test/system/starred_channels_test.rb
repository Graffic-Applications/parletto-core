require "application_system_test_case"

# Star a channel from its details (opened from its name) and it moves to a "Starred"
# section at the top of the sidebar, keeping its unread badge. It is still
# starred after a reload, and "Unstar" in the row's menu puts it back under
# Channels.
class StarredChannelsSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("starred-system@example.com", "Star Gazer")
    @organization = create_organization("Starred Org")
    @other = create_user("starred-sender@example.com", "Sender")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @favorite, @unread = %w[favorite-room unread-room].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    # Mentioning the user, so the row has a number (PCORE-479)
    %w[one two].each do |n|
      message = Message.create!(user: @other, channel: @unread, content: "<div>Unread #{n}</div>")
      Mention.create!(message: message, user: @user)
    end
    log_in_as(@user)
  end

  def section(title)
    find(:xpath, "//nav//div[div/div[#{heading(title)}]]")
  end

  def heading(title)
    "contains(@class, 'uppercase') and normalize-space()='#{title}'"
  end

  # The Star / Starred switch in the channel details (PCORE-780: the header
  # has no menu or star icon)
  def assert_star_item(label, pressed:)
    open_channel_details
    within("[data-testid='channel-details']") do
      assert_selector "button[aria-pressed='#{pressed}']", exact_text: label
    end
    find("body").send_keys(:escape)
    assert_no_selector "[data-testid='channel-details']"
  end

  def channel_link(channel)
    find("nav a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  test "star from the details and the row menu, reload, then unstar" do
    visit organization_organization_channel_path(@organization, @favorite)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    assert_no_xpath "//nav//div[#{heading('Starred')}]"

    open_channel_details
    within("[data-testid='channel-details']") { click_button "Star" }
    assert_selector "[data-testid='channel-details'] button[aria-pressed='true']", exact_text: "Starred"
    find("body").send_keys(:escape)

    assert_star_item("Starred", pressed: true)
    within(section("Starred")) { assert_link "favorite-room" }
    within(section("Channels")) { assert_no_link "favorite-room" }

    # From the sidebar, and the badge comes along
    channel_link(@unread).right_click
    within("[data-sidebar-row-menu]") { click_button "Star" }
    within(section("Starred")) { assert_link text: /unread-room\s*2/ }
    within(section("Channels")) { assert_no_link "unread-room" }
    assert_equal 2, @user.channel_memberships.where.not(starred_at: nil).count

    visit organization_organization_channel_path(@organization, @favorite)
    assert_selector "main", style: { transform: "none" }
    assert_star_item("Starred", pressed: true)
    within(section("Starred")) do
      assert_link "favorite-room"
      assert_link text: /unread-room\s*2/
    end

    channel_link(@favorite).right_click
    within("[data-sidebar-row-menu]") { click_button "Unstar" }

    within(section("Channels")) { assert_link "favorite-room" }
    within(section("Starred")) { assert_no_link "favorite-room" }
    assert_star_item("Star", pressed: false)
    assert_nil @user.channel_memberships.find_by(channel: @favorite).reload.starred_at

    channel_link(@unread).right_click
    within("[data-sidebar-row-menu]") { click_button "Unstar" }
    assert_no_xpath "//nav//div[#{heading('Starred')}]"
    within(section("Channels")) { assert_link text: /unread-room\s*2/ }
  end
end
