require "application_system_test_case"

# Notification schedule in Settings → Notifications. Outside the
# window the rail shows the pause like a manual one, linking to the schedule
# instead of resuming; saving a schedule that allows now clears it in
# another open tab at once.
class NotificationScheduleTest < ApplicationSystemTestCase
  DAYS = %w[Monday Tuesday Wednesday Thursday Friday Saturday Sunday].freeze

  def setup
    @created_objects = []
    @user = create_user("notification-schedule@example.com", "Sam Schedule")
    @organization = create_organization("Schedule Org")
    @channel = create_channel("schedule-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    # Every day but today, all day
    @today = (Time.current.utc.wday - 1) % 7
    @user.update!(time_zone: "UTC", notification_schedule_days: User::SCHEDULE_EVERY_DAY & ~(1 << @today))
  end

  test "the schedule's pause shows in the rail and lifts when today is allowed" do
    using_session(:other_tab) do
      log_in_as(@user)
      await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
      assert_selector "main", style: { transform: "none" }
      indicator = find("a[data-notifications-paused]")
      assert_match(/\ANotifications paused by your schedule until .+\z/, indicator["aria-label"])
      # The script was added in this session's browser; teardown runs in the other
      remove_cable_connects_script
    end

    log_in_as(@user)
    visit user_settings_notifications_path
    within("section[aria-labelledby='pause-notifications-heading']") do
      assert_text "Notifications paused by your schedule until"
      assert_no_button "Resume"
    end

    within("section[aria-labelledby='notification-schedule-heading']") do
      assert_equal "custom", find("#notification_schedule_mode").value
      assert_text "Times are in UTC."
      today = find("input[type='checkbox'][aria-label='#{DAYS[@today]}']")
      assert_not today.checked?
      today.click
      click_button "Save schedule"
    end

    within("section[aria-labelledby='pause-notifications-heading']") do
      assert_no_text "Notifications paused until"
      assert_button "30 minutes"
    end
    assert_equal User::SCHEDULE_EVERY_DAY, @user.reload.notification_schedule_days

    using_session(:other_tab) do
      assert_no_selector "[data-notifications-paused]"
    end
  end

  test "custom hours for today put a moon on your avatar until the next window" do
    @user.update!(notification_schedule_days: User::SCHEDULE_EVERY_DAY)
    log_in_as(@user)
    await_cable_subscription { visit organization_organization_channel_path(@organization, @channel) }
    assert_selector "main", style: { transform: "none" }
    assert_no_selector "[data-do-not-disturb]"

    visit user_settings_notifications_path
    # Today only from two hours ahead, so now is outside it; every other day all day
    from = Time.current.utc + 2.hours
    within("section[aria-labelledby='notification-schedule-heading']") do
      find("#notification_schedule_mode").select("Custom")
      set_time("#notification_schedule_start_#{@today}", from)
      set_time("#notification_schedule_end_#{@today}", from + 1.hour)
      click_button "Save schedule"
    end

    within("section[aria-labelledby='pause-notifications-heading']") do
      assert_text "Notifications paused by your schedule until"
    end
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    moon = find("[data-do-not-disturb]", visible: true)
    assert_match(/\ANotifications paused by your schedule until .+\z/, moon["aria-label"])
    start_minute = from.hour * 60 + from.min
    assert_includes @user.reload.notification_schedule_hours,
      { "day" => @today, "start_minute" => start_minute, "end_minute" => (start_minute + 60 - 1) % User::MINUTES_PER_DAY + 1 }
    assert_not @user.notifications_allowed_at?
  end

  private

  # A time input's value the way the browser sets it, so React sees the
  # change; typing into it depends on the browser's 12/24-hour locale
  def set_time(selector, time)
    execute_script(<<~JS, find(selector), time.strftime("%H:%M"))
      const [input, value] = arguments;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    JS
  end
end
