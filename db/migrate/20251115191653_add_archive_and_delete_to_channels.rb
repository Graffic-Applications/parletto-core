class AddArchiveAndDeleteToChannels < ActiveRecord::Migration[8.1]
  def up
    add_column :channels, :created_by_id, :integer
    add_column :channels, :archived_at, :datetime
    add_column :channels, :deleted_at, :datetime

    add_foreign_key :channels, :users, column: :created_by_id
    add_index :channels, :created_by_id
    add_index :channels, :archived_at
    add_index :channels, :deleted_at

    # Data migration: Set created_by_id for existing channels
    # Use first message author, or organization owner as fallback
    execute <<-SQL
      UPDATE channels
      SET created_by_id = (
        SELECT COALESCE(
          (SELECT user_id FROM messages WHERE channel_id = channels.id ORDER BY created_at ASC LIMIT 1),
          (SELECT user_id FROM organization_memberships WHERE organization_id = channels.organization_id AND role = 'owner' LIMIT 1)
        )
      )
      WHERE created_by_id IS NULL
    SQL
  end

  def down
    remove_index :channels, :deleted_at
    remove_index :channels, :archived_at
    remove_index :channels, :created_by_id
    remove_foreign_key :channels, :users, column: :created_by_id
    remove_column :channels, :deleted_at
    remove_column :channels, :archived_at
    remove_column :channels, :created_by_id
  end
end
