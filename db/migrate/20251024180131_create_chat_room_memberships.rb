class CreateChatRoomMemberships < ActiveRecord::Migration[8.1]
  def change
    create_table :chat_room_memberships do |t|
      t.references :user, null: false, foreign_key: true
      t.references :chat_room, null: false, foreign_key: true
      t.datetime :last_read_at

      t.timestamps
    end

    # Add indexes for efficient lookups
    add_index :chat_room_memberships, [ :user_id, :chat_room_id ], unique: true
    add_index :chat_room_memberships, :last_read_at
  end
end
