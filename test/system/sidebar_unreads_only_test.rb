require "application_system_test_case"

# The sidebar's "Unreads only" filter (PCORE-818): with one of two channels
# unread, it leaves that one and the open channel; marking it read takes
# its row away.
class SidebarUnreadsOnlySystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("unreads-only@example.com", "Filter Reader")
    @organization = create_organization("Unreads Only Org")
    @other = create_user("unreads-only-sender@example.com", "Filter Sender")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @open, @unread, @read = %w[open-room unread-room read-room].map do |name|
      channel = create_channel(name)
      ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago, unread_count: 0)
      ChannelMembership.find_or_create_by!(user: @other, channel: channel)
      channel
    end
    Message.create!(user: @other, channel: @unread, content: "<div>Something new</div>")
    log_in_as(@user)
  end

  def sidebar
    find("nav[aria-label='Channels and direct messages']")
  end

  def row_selector(channel)
    "a[href='#{organization_organization_channel_path(@organization, channel)}']"
  end

  test "shows only the unread channel and the open one, and drops a row once read" do
    visit organization_organization_channel_path(@organization, @open)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    sidebar.assert_selector "#{row_selector(@unread)} [data-sidebar-unread]"
    sidebar.assert_selector row_selector(@read)

    find("button[data-unreads-only-toggle][aria-pressed='false']").click

    assert_selector "button[data-unreads-only-toggle][aria-pressed='true']"
    sidebar.assert_no_selector row_selector(@read)
    sidebar.assert_selector row_selector(@unread)
    sidebar.assert_selector "#{row_selector(@open)}[aria-current='page']"

    sidebar.find(row_selector(@unread)).right_click
    find("[role=menuitem]", text: "Mark as read").click

    sidebar.assert_no_selector row_selector(@unread)
    sidebar.assert_selector row_selector(@open)
    assert_equal 0, @unread.channel_memberships.find_by(user: @user).reload.unread_count

    # Still on after a reload
    visit organization_organization_channel_path(@organization, @open)
    assert_selector "button[data-unreads-only-toggle][aria-pressed='true']"
    sidebar.assert_selector row_selector(@open)
    sidebar.assert_no_selector row_selector(@read)
  end
end
