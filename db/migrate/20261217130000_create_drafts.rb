class CreateDrafts < ActiveRecord::Migration[8.1]
  def change
    # A member's unsent composer text, synced to their other devices. One per
    # channel (parent_message_id NULL) and one per thread (the root message).
    create_table :drafts do |t|
      t.references :user, null: false, foreign_key: true, index: false
      t.references :organization, null: false, foreign_key: true
      t.references :channel, null: false, foreign_key: true
      t.references :parent_message, foreign_key: { to_table: :messages }
      t.text :body, null: false
      t.timestamps
    end

    # A NULL parent never collides in a plain unique index, so the channel
    # drafts get their own
    add_index :drafts, [ :user_id, :channel_id ], unique: true,
      where: "parent_message_id IS NULL", name: "index_drafts_on_user_channel"
    add_index :drafts, [ :user_id, :channel_id, :parent_message_id ], unique: true,
      where: "parent_message_id IS NOT NULL", name: "index_drafts_on_user_thread"
    add_index :drafts, [ :user_id, :organization_id ]
  end
end
