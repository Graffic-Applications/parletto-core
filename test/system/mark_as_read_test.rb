require "application_system_test_case"

# Right click on a sidebar channel with unread messages, choose
# "Mark as read", and its badge goes away and stays gone after a reload,
# while the other channel keeps its badge.
class MarkAsReadSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("mark-one-system@example.com", "Mark One")
    @organization = create_organization("Mark One Org")
    @other = create_user("mark-one-sender@example.com", "Sender")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @channels = %w[gamma-room delta-room].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    # Unread from another user: two in gamma, one in delta
    [ @channels[0], @channels[0], @channels[1] ].each_with_index do |channel, i|
      message = Message.create!(user: @other, channel: channel, content: "<div>Unread #{i}</div>")
      # Mentioning the user, so the rows have numbers (PCORE-479)
      Mention.create!(message: message, user: @user)
    end
    log_in_as(@user)
  end

  # With text: it waits for the badge. The sidebar paints from this browser's
  # cache before the counts arrive (PCORE-654), so a one-shot .text read
  # can see the row without its number (PCORE-681).
  def channel_link(channel, **options)
    find("nav a[href='#{organization_organization_channel_path(@organization, channel)}']", **options)
  end

  test "clears one channel's badge, and a reload stays clean" do
    visit organization_organization_home_path(@organization)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    assert channel_link(@channels[0], text: /gamma-room\s*2/)
    assert channel_link(@channels[1], text: /delta-room\s*1/)

    channel_link(@channels[0]).right_click
    within("[data-sidebar-row-menu]") { click_button "Mark as read" }

    assert_no_selector "[data-sidebar-row-menu]"
    within(channel_link(@channels[0])) { assert_no_selector "span.sr-only", text: "unread", visible: :all }
    assert channel_link(@channels[1], text: /delta-room\s*1/)
    # Still on the home page: marking read doesn't open the channel
    assert_current_path organization_organization_home_path(@organization)
    assert_equal [ 0, 1 ], @channels.map { |c| c.channel_memberships.find_by(user: @user).unread_count }

    visit organization_organization_home_path(@organization)
    assert_selector "main", style: { transform: "none" }
    # Delta's badge first: until the counts arrive no row has one, so gamma's
    # missing badge would prove nothing
    assert channel_link(@channels[1], text: /delta-room\s*1/)
    within(channel_link(@channels[0])) { assert_no_selector "span.sr-only", text: "unread", visible: :all }

    # Without unread the menu only offers to star it
    channel_link(@channels[0]).right_click
    within("[data-sidebar-row-menu]") do
      assert_button "Star"
      assert_no_button "Mark as read"
    end
  end
end
