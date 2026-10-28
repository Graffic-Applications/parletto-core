class AddCustomStatusToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :status_emoji, :string
    add_column :users, :status_text, :string
    add_column :users, :status_expires_at, :datetime
  end
end
