require "application_system_test_case"

# PCORE-220: pause notifications in Settings → Notifications. The page and
# the rail show "Notifications paused until ...", another open tab picks the
# pause up at once, and Resume clears it everywhere.
class PauseNotificationsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("pause-notifications@example.com", "Paula Pause")
    @organization = create_organization("Pause Org")
    @channel = create_channel("pause-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
  end

  test "pausing in Settings shows the indicator, and Resume clears it" do
    # Another tab, already open on a channel
    using_session(:other_tab) do
      log_in_as(@user)
      visit organization_organization_channel_path(@organization, @channel)
      assert_selector "main", style: { transform: "none" }
      assert_no_selector "[data-notifications-paused]"
    end

    log_in_as(@user)
    visit user_settings_notifications_path
    within("section[aria-labelledby='pause-notifications-heading']") do
      click_button "1 hour"
      assert_text "Notifications paused until"
      assert_button "Resume"
    end
    assert_in_delta 1.hour.from_now, @user.reload.notifications_paused_until, 1.minute

    using_session(:other_tab) do
      indicator = find("[data-notifications-paused]")
      assert_match(/\ANotifications paused until .+\. Resume\z/, indicator["aria-label"])
      indicator.click
      assert_no_selector "[data-notifications-paused]"
    end

    within("section[aria-labelledby='pause-notifications-heading']") do
      assert_no_text "Notifications paused until"
      assert_button "30 minutes"
    end
    assert_nil @user.reload.notifications_paused_until

    # And Resume from Settings itself
    within("section[aria-labelledby='pause-notifications-heading']") do
      click_button "Until tomorrow at 9 AM"
      assert_text "Notifications paused until tomorrow at 9:00 AM"
      click_button "Resume"
      assert_no_text "Notifications paused until"
    end
    assert_nil @user.reload.notifications_paused_until
  end
end
