require "application_system_test_case"

# "Close conversation" on a DM (PCORE-827): the row leaves the sidebar, and
# comes back by itself when the other person writes in it.
class CloseConversationSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("close-conversation@example.com", "Closer Reader")
    @organization = create_organization("Close Conversation Org")
    @other = create_user("close-conversation-friend@example.com", "Friend Writer")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("close-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @created_objects << @dm
    Message.create!(user: @other, channel: @dm, content: "<div>Old news</div>")
    @user.channel_memberships.find_by!(channel: @dm).mark_as_read!
    log_in_as(@user)
  end

  def sidebar
    find("nav[aria-label='Channels and direct messages']")
  end

  def dm_row
    "a[href='#{organization_organization_channel_path(@organization, @dm)}']"
  end

  test "closing a DM hides it until the other person writes" do
    await_cable_subscription do
      visit organization_organization_channel_path(@organization, @channel)
    end
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    sidebar.find(dm_row).right_click
    find("[role=menuitem]", text: "Close conversation").click

    sidebar.assert_no_selector dm_row
    assert_not_nil @user.channel_memberships.find_by!(channel: @dm).reload.closed_at
    # Still closed after a reload
    await_cable_subscription do
      visit organization_organization_channel_path(@organization, @channel)
    end
    sidebar.assert_selector "a", text: "close-room"
    sidebar.assert_no_selector dm_row

    Message.create!(user: @other, channel: @dm, content: "<div>Are you there?</div>")

    sidebar.assert_selector dm_row, text: "Friend Writer"
    assert_nil @user.channel_memberships.find_by!(channel: @dm).reload.closed_at
  end
end
