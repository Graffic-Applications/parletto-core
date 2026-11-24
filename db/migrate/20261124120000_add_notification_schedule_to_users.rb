class AddNotificationScheduleToUsers < ActiveRecord::Migration[8.1]
  def change
    # Monday is bit 0, Sunday bit 6; 127 is every day
    add_column :users, :notification_schedule_days, :integer, null: false, default: 127
    # Minutes after local midnight; 0..1440 is all day, end before start runs overnight
    add_column :users, :notification_schedule_start_minute, :integer, null: false, default: 0
    add_column :users, :notification_schedule_end_minute, :integer, null: false, default: 1440
  end
end
