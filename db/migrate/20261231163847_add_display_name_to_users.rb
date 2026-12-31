# Slack's display name (PCORE-981): optional, shown next to the user's
# messages, in DM names and the member list instead of the full name.
# Null shows the full name, as before.
class AddDisplayNameToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :display_name, :string
  end
end
