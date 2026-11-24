# Whether joining a channel posts "Bo joined #General" in it, on by default
# as in Slack. Owners turn it off in Settings → Details.
class AddJoinMessagesEnabledToOrganizations < ActiveRecord::Migration[8.1]
  def change
    add_column :organizations, :join_messages_enabled, :boolean, default: true, null: false
  end
end
