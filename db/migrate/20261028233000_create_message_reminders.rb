class CreateMessageReminders < ActiveRecord::Migration[8.1]
  def change
    create_table :message_reminders do |t|
      t.references :user, null: false, foreign_key: true, index: false
      t.references :message, null: false, foreign_key: true
      t.datetime :remind_at, null: false
      t.datetime :delivered_at
      t.timestamps
    end
    add_index :message_reminders, [ :user_id, :delivered_at, :remind_at ]
    add_index :message_reminders, [ :delivered_at, :remind_at ]
  end
end
