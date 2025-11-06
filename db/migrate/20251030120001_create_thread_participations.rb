class CreateThreadParticipations < ActiveRecord::Migration[7.1]
  def change
    create_table :thread_participations do |t|
      t.references :user, null: false, foreign_key: true
      t.bigint :root_message_id, null: false
      t.integer :unread_count, null: false, default: 0
      t.datetime :last_read_at

      t.timestamps
    end

    add_index :thread_participations, :root_message_id
    add_foreign_key :thread_participations, :messages, column: :root_message_id
    add_index :thread_participations, [ :user_id, :root_message_id ], unique: true, name: "index_thread_participations_on_user_and_root"
  end
end
