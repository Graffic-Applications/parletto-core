class CreateNativePushDevices < ActiveRecord::Migration[8.1]
  def change
    # The iOS or Android app on one device, opted in to native push: the
    # APNs or FCM token its operating system gave it. Tied to the session it
    # was registered in, as push_subscriptions are, so signing that session
    # out removes it; expired sessions are deleted without callbacks, which
    # only clears the column.
    create_table :native_push_devices do |t|
      t.references :user, null: false, foreign_key: true
      t.references :session, foreign_key: { on_delete: :nullify }
      t.string :platform, null: false, limit: 16
      t.string :token, null: false, limit: 512
      t.string :user_agent
      t.datetime :last_used_at
      t.timestamps
    end
    add_index :native_push_devices, :token, unique: true
  end
end
