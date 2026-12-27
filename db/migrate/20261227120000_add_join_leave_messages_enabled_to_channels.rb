# Whether "Bo joined #design" and "Bo left #design" are posted in this
# channel, on by default as in Slack. Channel details' "Show when people
# join or leave" turns it off (PCORE-825).
class AddJoinLeaveMessagesEnabledToChannels < ActiveRecord::Migration[8.1]
  def change
    add_column :channels, :join_leave_messages_enabled, :boolean, default: true, null: false
  end
end
