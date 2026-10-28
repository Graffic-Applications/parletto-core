class AddPresenceVisibleToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :presence_visible, :boolean, default: true, null: false
  end
end
