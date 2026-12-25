# The emoji someone reacted with or picked last, newest first (PCORE-719):
# the quick reactions, the same on every device
class AddRecentEmojiToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :recent_emoji, :json, default: [], null: false
  end
end
