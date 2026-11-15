# The dashboard and the Mentions page read a user's newest mentions first
# (PCORE-453). With only user_id indexed, PostgreSQL joined every message to
# all of the user's mentions and sorted them (9 ms at 500k); this index walks
# them newest first and stops at the limit. It covers user_id lookups too.
class AddNewestFirstIndexToMentions < ActiveRecord::Migration[8.1]
  def change
    add_index :mentions, [ :user_id, :created_at, :id ]
    remove_index :mentions, :user_id
  end
end
