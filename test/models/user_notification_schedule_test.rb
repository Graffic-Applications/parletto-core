require "test_helper"

# Notification schedule: User#notifications_allowed_at? and the pause it adds
# to User#notifications_paused_until_active
class UserNotificationScheduleTest < ActiveSupport::TestCase
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("schedule-user@example.com", "Schedule User")
  end

  def berlin(*args) = ActiveSupport::TimeZone["Europe/Berlin"].local(*args)
  def new_york(*args) = ActiveSupport::TimeZone["America/New_York"].local(*args)

  def schedule(days: User::SCHEDULE_EVERY_DAY, from:, to:, zone: "Europe/Berlin")
    @user.update!(time_zone: zone, notification_schedule_days: days,
                  notification_schedule_start_minute: from, notification_schedule_end_minute: to)
  end

  test "every day, all day is the default and never pauses" do
    assert @user.notification_schedule_always?
    assert @user.notifications_allowed_at?(Time.zone.local(2026, 11, 28, 3, 0))
    assert_nil @user.notifications_paused_until_active
    assert_nil @user.notification_schedule_closes_at
  end

  test "a daytime window" do
    schedule(from: 9 * 60, to: 18 * 60)

    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 24, 8, 59))
    assert @user.notifications_allowed_at?(berlin(2026, 11, 24, 9, 0))
    assert @user.notifications_allowed_at?(berlin(2026, 11, 24, 17, 59))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 24, 18, 0))

    travel_to berlin(2026, 11, 24, 19, 30) do
      assert_equal berlin(2026, 11, 25, 9, 0), @user.notifications_paused_until_active
      assert_nil @user.notification_schedule_closes_at
    end
    travel_to berlin(2026, 11, 24, 7, 0) do
      assert_equal berlin(2026, 11, 24, 9, 0), @user.notifications_paused_until_active
    end
    travel_to berlin(2026, 11, 24, 12, 0) do
      assert_nil @user.notifications_paused_until_active
      assert_equal berlin(2026, 11, 24, 18, 0), @user.notification_schedule_closes_at
    end
  end

  test "an overnight window 22:00–08:00" do
    schedule(from: 22 * 60, to: 8 * 60)

    assert @user.notifications_allowed_at?(berlin(2026, 11, 24, 23, 0))
    assert @user.notifications_allowed_at?(berlin(2026, 11, 25, 7, 59))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 25, 8, 0))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 25, 21, 59))

    travel_to berlin(2026, 11, 25, 12, 0) do
      assert_equal berlin(2026, 11, 25, 22, 0), @user.notifications_paused_until_active
    end
    travel_to berlin(2026, 11, 24, 23, 0) do
      assert_equal berlin(2026, 11, 25, 8, 0), @user.notification_schedule_closes_at
    end
    travel_to berlin(2026, 11, 25, 6, 0) do
      assert_equal berlin(2026, 11, 25, 8, 0), @user.notification_schedule_closes_at
    end
  end

  test "weekdays only on a Saturday" do
    schedule(days: User::SCHEDULE_WEEKDAYS, from: 9 * 60, to: 17 * 60)

    # Friday 27 November, Saturday 28, Monday 30
    assert @user.notifications_allowed_at?(berlin(2026, 11, 27, 10, 0))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 28, 10, 0))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 29, 10, 0))
    travel_to berlin(2026, 11, 28, 10, 0) do
      assert_equal berlin(2026, 11, 30, 9, 0), @user.notifications_paused_until_active
    end
  end

  test "an overnight window belongs to the day it starts on" do
    schedule(days: User::SCHEDULE_WEEKDAYS, from: 22 * 60, to: 8 * 60)

    # Friday night runs into Saturday morning; Sunday night is off until Monday 22:00
    assert @user.notifications_allowed_at?(berlin(2026, 11, 28, 7, 0))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 28, 23, 0))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 30, 7, 0))
    travel_to berlin(2026, 11, 28, 23, 0) do
      assert_equal berlin(2026, 11, 30, 22, 0), @user.notifications_paused_until_active
    end
  end

  test "custom days" do
    # Tuesday and Sunday
    schedule(days: 0b1000010, from: 0, to: User::MINUTES_PER_DAY)

    assert @user.notifications_allowed_at?(berlin(2026, 11, 24, 23, 59))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 25, 0, 0))
    assert @user.notifications_allowed_at?(berlin(2026, 11, 29, 12, 0))
    travel_to berlin(2026, 11, 25, 12, 0) do
      assert_equal berlin(2026, 11, 29, 0, 0), @user.notifications_paused_until_active
    end
    travel_to berlin(2026, 11, 24, 12, 0) do
      assert_equal berlin(2026, 11, 25, 0, 0), @user.notification_schedule_closes_at
    end
  end

  test "the same instant in two time zones" do
    instant = Time.utc(2026, 11, 24, 7, 30) # 08:30 in Berlin, 02:30 in New York

    schedule(from: 8 * 60, to: 18 * 60, zone: "Europe/Berlin")
    travel_to(instant) { assert_nil @user.notifications_paused_until_active }

    schedule(from: 8 * 60, to: 18 * 60, zone: "America/New_York")
    travel_to(instant) { assert_equal new_york(2026, 11, 24, 8, 0), @user.notifications_paused_until_active }
  end

  test "no time zone counts in UTC" do
    @user.update!(notification_schedule_start_minute: 8 * 60, notification_schedule_end_minute: 18 * 60)

    assert_nil @user.time_zone
    assert @user.notifications_allowed_at?(Time.utc(2026, 11, 24, 8, 0))
    assert_not @user.notifications_allowed_at?(Time.utc(2026, 11, 24, 7, 59))
  end

  test "the window keeps the wall clock across DST" do
    schedule(from: 8 * 60, to: 18 * 60, zone: "America/New_York")

    # Clocks went forward on Sunday 8 March 2026 and back on Sunday 1 November
    assert_not @user.notifications_allowed_at?(new_york(2026, 3, 8, 7, 59))
    assert @user.notifications_allowed_at?(new_york(2026, 3, 8, 8, 0))
    travel_to new_york(2026, 3, 8, 3, 30) do
      assert_equal Time.utc(2026, 3, 8, 12, 0), @user.notifications_paused_until_active
    end
    travel_to new_york(2026, 3, 7, 20, 0) do
      assert_equal Time.utc(2026, 3, 8, 12, 0), @user.notifications_paused_until_active
    end
    travel_to new_york(2026, 10, 31, 20, 0) do
      assert_equal Time.utc(2026, 11, 1, 13, 0), @user.notifications_paused_until_active
    end
    travel_to new_york(2026, 11, 1, 12, 0) do
      assert_equal Time.utc(2026, 11, 1, 23, 0), @user.notification_schedule_closes_at
    end
  end

  test "a window starting in the hour DST skips opens an hour later" do
    schedule(from: 2 * 60 + 30, to: 6 * 60, zone: "Europe/Berlin")

    # Clocks jumped from 02:00 to 03:00 on Sunday 29 March 2026
    travel_to berlin(2026, 3, 29, 1, 0) do
      assert_equal Time.utc(2026, 3, 29, 1, 30), @user.notifications_paused_until_active
    end
    assert @user.notifications_allowed_at?(berlin(2026, 3, 29, 3, 30))
  end

  test "the later of the manual pause and the next window start" do
    schedule(from: 9 * 60, to: 18 * 60)

    travel_to berlin(2026, 11, 24, 12, 0) do
      # Ends inside the window
      @user.update!(notifications_paused_until: berlin(2026, 11, 24, 13, 0))
      assert_equal berlin(2026, 11, 24, 13, 0), @user.notifications_paused_until_active
      assert_not @user.notifications_paused_by_schedule?
      # Ends after the window closes, so it lasts until the next one
      @user.update!(notifications_paused_until: berlin(2026, 11, 24, 20, 0))
      assert_equal berlin(2026, 11, 25, 9, 0), @user.notifications_paused_until_active
      assert @user.notifications_paused_by_schedule?
    end
    travel_to berlin(2026, 11, 24, 20, 0) do
      # Ends before the window opens
      @user.update!(notifications_paused_until: berlin(2026, 11, 24, 21, 0))
      assert_equal berlin(2026, 11, 25, 9, 0), @user.notifications_paused_until_active
      # Ends after it opens
      @user.update!(notifications_paused_until: berlin(2026, 11, 25, 10, 0))
      assert_equal berlin(2026, 11, 25, 10, 0), @user.notifications_paused_until_active
    end
  end

  test "validates the schedule" do
    @user.notification_schedule_days = 0
    assert_not @user.valid?
    assert_includes @user.errors[:notification_schedule_days], "must include at least one day"

    @user.notification_schedule_days = 128
    assert_not @user.valid?

    @user.notification_schedule_days = User::SCHEDULE_WEEKDAYS
    @user.notification_schedule_start_minute = 600
    @user.notification_schedule_end_minute = 600
    assert_not @user.valid?
    assert_includes @user.errors[:notification_schedule_end_minute], "must differ from the start"

    @user.notification_schedule_start_minute = User::MINUTES_PER_DAY
    assert_not @user.valid?

    @user.notification_schedule_start_minute = 22 * 60
    @user.notification_schedule_end_minute = 0
    assert_not @user.valid?

    @user.notification_schedule_end_minute = 8 * 60
    assert @user.valid?
  end

  def chicago(*args) = ActiveSupport::TimeZone["America/Chicago"].local(*args)

  test "do not disturb 18:00–09:00 on weekdays, America/Chicago against UTC" do
    # Allowed 09:00–18:00 Monday to Friday: outside it, do not disturb
    schedule(days: User::SCHEDULE_WEEKDAYS, from: 9 * 60, to: 18 * 60, zone: "America/Chicago")

    # Tuesday 24 November 2026: 17:59 in Chicago is 23:59 UTC, 18:00 is past midnight UTC
    assert @user.notifications_allowed_at?(chicago(2026, 11, 24, 17, 59))
    assert_not @user.notifications_allowed_at?(Time.utc(2026, 11, 25, 0, 0))
    # 08:59 Wednesday in Chicago, 14:59 UTC, still before the window
    assert_not @user.notifications_allowed_at?(Time.utc(2026, 11, 25, 14, 59))
    assert @user.notifications_allowed_at?(Time.utc(2026, 11, 25, 15, 0))
    travel_to Time.utc(2026, 11, 25, 3, 0) do
      assert_equal chicago(2026, 11, 25, 9, 0), @user.notifications_paused_until_active
      assert @user.notifications_paused_by_schedule?
    end
    # Friday evening to Monday morning
    travel_to chicago(2026, 11, 27, 18, 0) do
      assert_equal chicago(2026, 11, 30, 9, 0), @user.notifications_paused_until_active
    end

    # The same schedule in UTC: Tuesday 18:30 UTC is noon in Chicago
    schedule(days: User::SCHEDULE_WEEKDAYS, from: 9 * 60, to: 18 * 60, zone: "UTC")
    assert_not @user.notifications_allowed_at?(Time.utc(2026, 11, 24, 18, 30))
    schedule(days: User::SCHEDULE_WEEKDAYS, from: 9 * 60, to: 18 * 60, zone: "America/Chicago")
    assert @user.notifications_allowed_at?(Time.utc(2026, 11, 24, 18, 30))
  end

  test "custom hours for each day" do
    # Monday to Thursday 09:00–18:00 (the start and end), Friday 09:00–13:00,
    # Sunday overnight 22:00–06:00 into Monday, Saturday off
    schedule(days: 0b1011111, from: 9 * 60, to: 18 * 60)
    @user.update!(notification_schedule_hours: [
      { day: 6, start_minute: 22 * 60, end_minute: 6 * 60 },
      { "day" => "4", "start_minute" => "540", "end_minute" => "780" }
    ])
    assert_equal [ { "day" => 4, "start_minute" => 540, "end_minute" => 780 },
                   { "day" => 6, "start_minute" => 1320, "end_minute" => 360 } ], @user.reload.notification_schedule_hours
    assert_not @user.notification_schedule_always?

    # Thursday 26, Friday 27, Saturday 28, Sunday 29, Monday 30 November
    assert @user.notifications_allowed_at?(berlin(2026, 11, 26, 17, 0))
    assert @user.notifications_allowed_at?(berlin(2026, 11, 27, 12, 59))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 27, 13, 0))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 28, 12, 0))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 29, 21, 59))
    assert @user.notifications_allowed_at?(berlin(2026, 11, 29, 23, 0))
    assert @user.notifications_allowed_at?(berlin(2026, 11, 30, 5, 59))
    assert_not @user.notifications_allowed_at?(berlin(2026, 11, 30, 7, 0))
    assert @user.notifications_allowed_at?(berlin(2026, 11, 30, 9, 0))

    travel_to berlin(2026, 11, 27, 12, 0) do
      assert_equal berlin(2026, 11, 27, 13, 0), @user.notification_schedule_closes_at
    end
    travel_to berlin(2026, 11, 27, 14, 0) do
      assert_equal berlin(2026, 11, 29, 22, 0), @user.notifications_paused_until_active
    end
    travel_to berlin(2026, 11, 29, 23, 0) do
      assert_equal berlin(2026, 11, 30, 6, 0), @user.notification_schedule_closes_at
    end
    travel_to berlin(2026, 11, 30, 5, 0) do
      assert_equal berlin(2026, 11, 30, 6, 0), @user.notification_schedule_closes_at
    end
    travel_to berlin(2026, 11, 30, 7, 0) do
      assert_equal berlin(2026, 11, 30, 9, 0), @user.notifications_paused_until_active
    end

    # Clearing the custom hours goes back to the start and end every day on
    @user.update!(notification_schedule_hours: [])
    assert_nil @user.reload.notification_schedule_hours
    assert @user.notifications_allowed_at?(berlin(2026, 11, 27, 17, 0))
  end

  test "custom hours of all day on every day are no schedule" do
    @user.update!(notification_schedule_hours: (0..6).map { |day| { day: day, start_minute: 0, end_minute: 1440 } })
    assert @user.notification_schedule_always?
    @user.update!(notification_schedule_hours: [ { day: 2, start_minute: 0, end_minute: 1439 } ])
    assert_not @user.notification_schedule_always?
  end

  test "validates the custom hours" do
    [
      [ { day: 7, start_minute: 0, end_minute: 60 } ],
      [ { day: 0, start_minute: 60, end_minute: 60 } ],
      [ { day: 0, start_minute: 1440, end_minute: 60 } ],
      [ { day: 0, start_minute: 0, end_minute: 0 } ],
      [ { day: 0, start_minute: "nine", end_minute: 60 } ],
      [ { day: 0, start_minute: 0, end_minute: 60 }, { day: 0, start_minute: 0, end_minute: 90 } ],
      [ 5 ]
    ].each do |hours|
      @user.notification_schedule_hours = hours
      assert_not @user.valid?, hours.inspect
      assert @user.errors[:notification_schedule_hours].any?
    end

    @user.notification_schedule_hours = [ { day: 0, start_minute: 0, end_minute: 1440 } ]
    assert @user.valid?
  end

  test "saving the schedule broadcasts the pause it makes" do
    @user.update!(time_zone: "Europe/Berlin")
    travel_to berlin(2026, 11, 24, 20, 0) do
      assert_broadcast_on(NotificationsChannel.broadcasting_for(@user), {
        type: "notifications_paused", paused_until: berlin(2026, 11, 25, 9, 0).iso8601, paused_by_schedule: true, schedule_closes_at: nil
      }) do
        @user.update!(notification_schedule_start_minute: 9 * 60, notification_schedule_end_minute: 18 * 60)
      end
      assert_broadcast_on(NotificationsChannel.broadcasting_for(@user), {
        type: "notifications_paused", paused_until: nil, paused_by_schedule: false, schedule_closes_at: berlin(2026, 11, 24, 21, 0).iso8601
      }) do
        @user.update!(notification_schedule_end_minute: 21 * 60)
      end
    end
  end
end
