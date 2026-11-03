class CreatePushSubscriptions < ActiveRecord::Migration[8.1]
  def change
    # One browser's Web Push subscription (PCORE-285). The session it was made
    # in, when known, so signing that session out removes it; expired sessions
    # are deleted without callbacks, which only clears the column.
    create_table :push_subscriptions do |t|
      t.references :user, null: false, foreign_key: true
      t.references :session, foreign_key: { on_delete: :nullify }
      t.string :endpoint, null: false, limit: 2048
      t.string :p256dh, null: false
      t.string :auth, null: false
      t.string :user_agent
      t.datetime :last_used_at
      t.timestamps
    end
    add_index :push_subscriptions, :endpoint, unique: true
  end
end
