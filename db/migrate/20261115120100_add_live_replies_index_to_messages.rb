# The dashboard orders a user's threads by their newest reply that isn't
# deleted (PCORE-453). This index holds only those replies, by root and time,
# so each root's MAX(created_at) is one index-only lookup instead of reading
# all of its replies (10 ms to 5 ms on PostgreSQL at 500k). It doesn't replace
# index_messages_on_thread_root_id, whose implied rowid serves the
# "thread_root_id = ? AND id < ?" lookups on SQLite.
class AddLiveRepliesIndexToMessages < ActiveRecord::Migration[8.1]
  def change
    add_index :messages, [ :thread_root_id, :created_at ], name: "index_messages_on_live_replies",
      where: "thread_root_id IS NOT NULL AND deleted_at IS NULL"
  end
end
