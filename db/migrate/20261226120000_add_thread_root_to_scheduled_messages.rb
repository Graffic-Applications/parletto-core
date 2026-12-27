# A scheduled thread reply (PCORE-804): the thread it goes in, and whether
# it is also sent to the channel. None for a message in the channel itself.
# Hard-deleting the root deletes its scheduled replies; a soft-deleted root
# has them cancelled when they come due (SendScheduledMessagesJob).
class AddThreadRootToScheduledMessages < ActiveRecord::Migration[8.1]
  def change
    add_reference :scheduled_messages, :thread_root, foreign_key: { to_table: :messages, on_delete: :cascade }
    add_column :scheduled_messages, :also_in_channel, :boolean, default: false, null: false
  end
end
