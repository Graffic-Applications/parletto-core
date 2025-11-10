class AddUnreadCountToChatRoomMemberships < ActiveRecord::Migration[8.1]
  def up
    # Add the column with default 0 and not null
    add_column :chat_room_memberships, :unread_count, :integer, default: 0, null: false

    # Add index for efficient queries
    add_index :chat_room_memberships, :unread_count
  end

  def down
    remove_index :chat_room_memberships, :unread_count
    remove_column :chat_room_memberships, :unread_count
  end
end
