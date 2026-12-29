require "application_system_test_case"

# Each sidebar section sorts Alphabetically or By recent activity from its
# header menu (PCORE-872): By recent activity on Channels puts the newest
# message first, a new message in the alphabetically last channel moves it
# to the top live, and the choice survives a reload.
class SidebarSectionSortSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("section-sort@example.com", "Sort Reader")
    @organization = create_organization("Section Sort Org")
    @other = create_user("section-sort-sender@example.com", "Sort Sender")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    # mike-room had the latest message, zulu-room the oldest
    @alpha, @mike, @zulu = { "alpha-room" => 2, "mike-room" => 1, "zulu-room" => 3 }.map do |name, hours_ago|
      channel = create_channel(name)
      channel.update_column(:last_message_at, hours_ago.hours.ago)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: Time.current, unread_count: 0)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    # General, which the user is in, stays below them
    @organization.channels.find_by(name: "General")&.update_column(:last_message_at, nil)
    log_in_as(@user)
  end

  def channels_section
    find(:xpath, "//nav//div[div/div[contains(@class, 'uppercase') and normalize-space()='Channels']]")
  end

  # The section's channel rows in order, by name, once they are in +expected+
  def assert_channel_order(expected)
    paths = expected.map { |channel| organization_organization_channel_path(@organization, channel) }
    actual = nil
    channels_section.synchronize do
      actual = channels_section.all("a").map { |link| URI(link[:href]).path } & paths
      raise Capybara::ExpectationNotMet, "order #{actual}" unless actual == paths
    end
    assert_equal paths, actual
  end

  def choose_sort(label)
    find("button[aria-label='Channel options']").click
    within("[data-sidebar-row-menu] [role=group][aria-label=Sort]") do
      find("[role=menuitemradio]", text: label).click
    end
    assert_no_selector "[data-sidebar-row-menu]"
  end

  test "By recent activity on Channels, then a message in the last channel moves it to the top" do
    visit organization_organization_home_path(@organization)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    assert_channel_order([ @alpha, @mike, @zulu ])

    choose_sort "By recent activity"
    assert_channel_order([ @mike, @alpha, @zulu ])

    message = Message.create!(user: @other, channel: @zulu, content: "<div>News</div>")
    MessageNotificationService.broadcast(message: message, organization: @organization)
    assert_channel_order([ @zulu, @mike, @alpha ])

    # Kept on this device after a reload, with the check on its choice
    visit organization_organization_home_path(@organization)
    assert_selector "main", style: { transform: "none" }
    assert_channel_order([ @zulu, @mike, @alpha ])
    find("button[aria-label='Channel options']").click
    assert_selector "[role=menuitemradio][aria-checked=true]", text: "By recent activity"
    assert_selector "[role=menuitemradio][aria-checked=false]", text: "Alphabetically"
    find("[role=menuitemradio]", text: "Alphabetically").click
    assert_channel_order([ @alpha, @mike, @zulu ])
  end
end
