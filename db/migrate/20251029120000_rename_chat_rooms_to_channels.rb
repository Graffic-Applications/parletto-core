class RenameChatRoomsToChannels < ActiveRecord::Migration[8.1]
  def up
    # Messages: drop FK to chat_rooms before renaming column
    if foreign_key_exists?(:messages, :chat_rooms)
      remove_foreign_key :messages, :chat_rooms
    end

    # Memberships: drop FK to chat_rooms before table/column renames
    if foreign_key_exists?(:chat_room_memberships, :chat_rooms)
      remove_foreign_key :chat_room_memberships, :chat_rooms
    end
    if foreign_key_exists?(:chat_room_memberships, :users)
      # keep the users FK; table is being renamed but the FK target stays users
      remove_foreign_key :chat_room_memberships, :users
    end

    # Rename tables
    if table_exists?(:chat_rooms)
      rename_table :chat_rooms, :channels
    end
    if table_exists?(:chat_room_memberships)
      rename_table :chat_room_memberships, :channel_memberships
    end

    # Rename foreign key column on memberships to match new association name
    if column_exists?(:channel_memberships, :chat_room_id)
      rename_column :channel_memberships, :chat_room_id, :channel_id
    end

    # Rename indexes that include table names (Rails doesn't auto-rename index names)
    if index_name_exists?(:channel_memberships, "index_chat_room_memberships_on_chat_room_id")
      rename_index :channel_memberships,
                   "index_chat_room_memberships_on_chat_room_id",
                   "index_channel_memberships_on_channel_id"
    end
    if index_name_exists?(:channel_memberships, "index_chat_room_memberships_on_user_id_and_chat_room_id")
      rename_index :channel_memberships,
                   "index_chat_room_memberships_on_user_id_and_chat_room_id",
                   "index_channel_memberships_on_user_id_and_channel_id"
    end
    if index_name_exists?(:channel_memberships, "index_chat_room_memberships_on_user_id")
      rename_index :channel_memberships,
                   "index_chat_room_memberships_on_user_id",
                   "index_channel_memberships_on_user_id"
    end
    if index_name_exists?(:channel_memberships, "index_chat_room_memberships_on_last_read_at")
      rename_index :channel_memberships,
                   "index_chat_room_memberships_on_last_read_at",
                   "index_channel_memberships_on_last_read_at"
    end
    if index_name_exists?(:channels, "index_chat_rooms_on_organization_id")
      rename_index :channels,
                   "index_chat_rooms_on_organization_id",
                   "index_channels_on_organization_id"
    end

    # Messages: rename column and related index
    if column_exists?(:messages, :chat_room_id)
      if index_name_exists?(:messages, "index_messages_on_chat_room_id")
        remove_index :messages, name: "index_messages_on_chat_room_id"
      end
      rename_column :messages, :chat_room_id, :channel_id
      add_index :messages, :channel_id, name: "index_messages_on_channel_id"
    end

    # Recreate foreign keys with new targets
    add_foreign_key :messages, :channels
    add_foreign_key :channel_memberships, :channels
    add_foreign_key :channel_memberships, :users
  end

  def down
    # Drop new FKs
    if foreign_key_exists?(:messages, :channels)
      remove_foreign_key :messages, :channels
    end
    if foreign_key_exists?(:channel_memberships, :channels)
      remove_foreign_key :channel_memberships, :channels
    end
    if foreign_key_exists?(:channel_memberships, :users)
      remove_foreign_key :channel_memberships, :users
    end

    # Messages: rename column back
    if index_name_exists?(:messages, "index_messages_on_channel_id")
      remove_index :messages, name: "index_messages_on_channel_id"
    end
    if column_exists?(:messages, :channel_id)
      rename_column :messages, :channel_id, :chat_room_id
      add_index :messages, :chat_room_id, name: "index_messages_on_chat_room_id"
    end

    # Rename indexes back on memberships and channels
    if index_name_exists?(:channels, "index_channels_on_organization_id")
      rename_index :channels,
                   "index_channels_on_organization_id",
                   "index_chat_rooms_on_organization_id"
    end
    if index_name_exists?(:channel_memberships, "index_channel_memberships_on_channel_id")
      rename_index :channel_memberships,
                   "index_channel_memberships_on_channel_id",
                   "index_chat_room_memberships_on_chat_room_id"
    end
    if index_name_exists?(:channel_memberships, "index_channel_memberships_on_user_id_and_channel_id")
      rename_index :channel_memberships,
                   "index_channel_memberships_on_user_id_and_channel_id",
                   "index_chat_room_memberships_on_user_id_and_chat_room_id"
    end
    if index_name_exists?(:channel_memberships, "index_channel_memberships_on_user_id")
      rename_index :channel_memberships,
                   "index_channel_memberships_on_user_id",
                   "index_chat_room_memberships_on_user_id"
    end
    if index_name_exists?(:channel_memberships, "index_channel_memberships_on_last_read_at")
      rename_index :channel_memberships,
                   "index_channel_memberships_on_last_read_at",
                   "index_chat_room_memberships_on_last_read_at"
    end

    # Rename tables back
    if table_exists?(:channel_memberships)
      rename_table :channel_memberships, :chat_room_memberships
    end
    if table_exists?(:channels)
      rename_table :channels, :chat_rooms
    end

    # Recreate old FKs
    add_foreign_key :messages, :chat_rooms
    add_foreign_key :chat_room_memberships, :chat_rooms
    add_foreign_key :chat_room_memberships, :users
  end
end
