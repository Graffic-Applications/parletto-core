require "application_system_test_case"

# PCORE-228: the channel header's actions menu sets the channel's
# notification level: All messages, Only mentions or Muted. The pick is
# checked in the menu and kept after a reload.
class NotificationLevelSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("level-system@example.com", "Level Picker")
    @organization = create_organization("Level Org")
    @channel = create_channel("level-room")
    @membership = ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  def open_actions
    find("button[aria-label='Channel actions']").click
  end

  def level_option(label, checked:)
    find("[role='group'][aria-label='Notifications'] button[role='menuitemradio'][aria-checked='#{checked}']",
      text: label)
  end

  test "set Only mentions, then Muted, then back to All messages from the header menu" do
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    open_actions
    level_option("All messages", checked: true)
    level_option("Only mentions", checked: false).click
    assert_text "Notifying you of mentions only"
    assert_equal "mentions", @membership.reload.notification_level

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    open_actions
    level_option("Only mentions", checked: true)
    level_option("Muted", checked: false).click
    assert_text "Channel muted"
    assert @membership.reload.muted

    open_actions
    level_option("Muted", checked: true)
    level_option("All messages", checked: false).click
    assert_text "Notifying you of all messages"
    assert_equal "all", @membership.reload.notification_level
  end
end
