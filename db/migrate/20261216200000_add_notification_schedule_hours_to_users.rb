class AddNotificationScheduleHoursToUsers < ActiveRecord::Migration[8.1]
  def change
    # Notification schedule, Custom: each day's own hours,
    # [{ "day", "start_minute", "end_minute" }] with Monday day 0. nil, or a
    # day missing, uses notification_schedule_start/end_minute. See User.
    add_column :users, :notification_schedule_hours, :json
  end
end
