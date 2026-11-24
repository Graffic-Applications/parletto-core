# A notification schedule of three hours, every day, in UTC, with the
# current time inside it or two hours before it opens. Relative to now, so
# sessions and away windows need no clock travel.
module NotificationScheduleTestHelper
  def schedule_notifications(user, now_inside:)
    now = Time.current.utc
    minute = now.hour * 60 + now.min
    start = (now_inside ? minute - 60 : minute + 120) % User::MINUTES_PER_DAY
    user.update!(time_zone: nil, notification_schedule_start_minute: start,
                 notification_schedule_end_minute: (start + 180 - 1) % User::MINUTES_PER_DAY + 1)
  end
end
