class AddNotificationsPausedUntilToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :notifications_paused_until, :datetime
  end
end
