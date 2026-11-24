# What a message is: "message" for one someone wrote, "system_join" for the
# line posted when someone joins a channel ("Bo joined #General"). A constant
# default, so neither SQLite nor PostgreSQL rewrites the table.
class AddKindToMessages < ActiveRecord::Migration[8.1]
  def change
    add_column :messages, :kind, :string, default: "message", null: false
  end
end
