require "application_system_test_case"

# The channel details set the channel's notification level: All messages,
# Only mentions or Nothing in a sheet, Mute as a switch of its own. The pick
# is kept after a reload.
class NotificationLevelSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("level-system@example.com", "Level Picker")
    @organization = create_organization("Level Org")
    @channel = create_channel("level-room")
    @membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def assert_level_shown(label)
    assert_selector "[data-testid='channel-details-notification-level']", exact_text: label
  end

  test "on a computer set Only mentions, then Muted, then back to All messages from the details" do
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    open_channel_details
    assert_level_shown "All messages"
    find("[data-testid='channel-details'] button[aria-haspopup='dialog']", text: "Notifications").click
    find("[data-testid='notification-level-sheet'] [role='radio']", text: "Only mentions").click
    assert_text "Notifying you of mentions only"
    assert_equal "mentions", @membership.reload.notification_level

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    open_channel_details
    assert_level_shown "Only mentions"
    find("button[role='switch'][aria-checked='false']", text: "Mute channel").click
    assert_text "Channel muted"
    assert @membership.reload.muted

    find("button[role='switch'][aria-checked='true']", text: "Mute channel").click
    assert_text "Notifying you of all messages"
    assert_equal "all", @membership.reload.notification_level
  end
end
