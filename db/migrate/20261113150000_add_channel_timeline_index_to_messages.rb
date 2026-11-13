# The channel timeline pages by created_at, id within a channel (PCORE-439).
# Without this index SQLite sorted the channel's whole history on every page.
class AddChannelTimelineIndexToMessages < ActiveRecord::Migration[8.1]
  def change
    add_index :messages, [ :channel_id, :created_at, :id ]
  end
end
