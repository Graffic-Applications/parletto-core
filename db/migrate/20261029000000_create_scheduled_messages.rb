class CreateScheduledMessages < ActiveRecord::Migration[8.1]
  def change
    create_table :scheduled_messages do |t|
      t.references :user, null: false, foreign_key: true, index: false
      t.references :channel, null: false, foreign_key: true
      t.text :content, null: false
      t.datetime :send_at, null: false
      t.datetime :sent_at
      t.datetime :cancelled_at
      t.references :message, foreign_key: { on_delete: :nullify }
      t.timestamps
    end
    add_index :scheduled_messages, [ :user_id, :sent_at, :cancelled_at, :send_at ], name: "index_scheduled_messages_on_user_pending"
    add_index :scheduled_messages, [ :sent_at, :cancelled_at, :send_at ], name: "index_scheduled_messages_on_pending"
  end
end
