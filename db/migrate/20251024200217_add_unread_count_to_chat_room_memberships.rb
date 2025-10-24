class AddUnreadCountToChatRoomMemberships < ActiveRecord::Migration[8.1]
  def up
    # Add the column with default 0 and not null
    add_column :chat_room_memberships, :unread_count, :integer, default: 0, null: false

    # Add index for efficient queries
    add_index :chat_room_memberships, :unread_count

    # Backfill existing memberships by calculating current unread counts
    ChatRoomMembership.find_each do |membership|
      # Calculate unread count using the old method
      unread_count = if membership.last_read_at.nil?
        membership.chat_room.messages
                   .where.not(user: membership.user)
                   .count
      else
        membership.chat_room.messages
                   .where("created_at > ?", membership.last_read_at)
                   .where.not(user: membership.user)
                   .count
      end

      # Update the membership with the calculated count
      membership.update_column(:unread_count, unread_count)
    end
  end

  def down
    remove_index :chat_room_memberships, :unread_count
    remove_column :chat_room_memberships, :unread_count
  end
end
