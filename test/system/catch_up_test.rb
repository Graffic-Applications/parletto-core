require "application_system_test_case"

# Another user posts in two channels; Catch up from the sidebar shows them
# one card at a time. Keep unread on one leaves its badge, Mark as read on
# the other clears it, and it ends with "You're all caught up".
class CatchUpSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("catch-up-system@example.com", "Catch Up Reader")
    @organization = create_organization("Catch Up Org")
    @other = create_user("catch-up-sender@example.com", "Catch Up Sender")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @north, @south = %w[north-room south-room].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago, unread_count: 0)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    Message.create!(user: @other, channel: @north, content: "<div>North one</div>")
    Message.create!(user: @other, channel: @north, content: "<div>North two</div>")
    Message.create!(user: @other, channel: @south, content: "<div>South one</div>")
    # Newest message first: north, then south
    @north.update_columns(last_message_at: 1.minute.ago)
    @south.update_columns(last_message_at: 2.minutes.ago)
    log_in_as(@user)
  end

  def sidebar
    find("nav[aria-label='Channels and direct messages']")
  end

  def channel_link(channel)
    sidebar.find("a[href='#{organization_organization_channel_path(@organization, channel)}']")
  end

  def assert_unreads_count(count)
    assert sidebar.find("a[href='#{organization_organization_unreads_path(@organization)}']", text: /Unreads\s*#{count}/)
  end

  def unread_counts
    [ @north, @south ].map { |c| c.channel_memberships.find_by(user: @user).unread_count }
  end

  def open_catch_up
    visit organization_organization_home_path(@organization)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    assert_unreads_count 3
    sidebar.find("a[href='#{organization_organization_catch_up_path(@organization)}']", text: "Catch up").click
    assert_current_path organization_organization_catch_up_path(@organization)
  end

  test "Mark as read clears a badge, Keep unread keeps it" do
    open_catch_up

    within("[data-catch-up-card='#{@north.id}']") do
      assert_text "#north-room"
      assert_text "North one"
      assert_text "North two"
    end
    assert_selector "[data-catch-up-progress]", text: "1 of 2"
    click_button "Mark as read"

    within("[data-catch-up-card='#{@south.id}']") { assert_text "South one" }
    assert_selector "[data-catch-up-progress]", text: "2 of 2"
    click_button "Keep unread"

    assert_text "You're all caught up"
    assert_text "1 marked as read, 1 kept unread"
    within(channel_link(@north)) { assert_no_selector "[data-sidebar-unread]" }
    within(channel_link(@south)) { assert_selector "[data-sidebar-unread]", text: "south-room" }
    assert_unreads_count 1
    assert_equal [ 0, 1 ], unread_counts
  end

  test "arrow keys: → marks read, ← keeps unread" do
    open_catch_up

    assert_selector "[data-catch-up-card='#{@north.id}']"
    find("body").send_keys(:left)
    assert_selector "[data-catch-up-card='#{@south.id}']"
    find("body").send_keys(:right)

    assert_text "You're all caught up"
    within(channel_link(@south)) { assert_no_selector "[data-sidebar-unread]" }
    within(channel_link(@north)) { assert_selector "[data-sidebar-unread]", text: "north-room" }
    assert_unreads_count 2
    assert_equal [ 2, 0 ], unread_counts
  end
end
