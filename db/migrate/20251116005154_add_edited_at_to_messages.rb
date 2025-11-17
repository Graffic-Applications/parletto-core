class AddEditedAtToMessages < ActiveRecord::Migration[8.1]
  def change
    add_column :messages, :edited_at, :datetime
    add_index :messages, :edited_at
  end
end
