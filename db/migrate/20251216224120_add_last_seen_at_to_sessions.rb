class AddLastSeenAtToSessions < ActiveRecord::Migration[8.1]
  def change
    add_column :sessions, :last_seen_at, :datetime

    # Add index for efficient cleanup queries
    add_index :sessions, :last_seen_at

    # Set last_seen_at to created_at for existing sessions
    reversible do |dir|
      dir.up do
        execute "UPDATE sessions SET last_seen_at = created_at WHERE last_seen_at IS NULL"
      end
    end
  end
end
