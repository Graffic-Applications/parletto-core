class AddThreadFieldsToMessages < ActiveRecord::Migration[7.1]
  def change
    add_column :messages, :thread_root_id, :bigint
    add_column :messages, :replies_count, :integer, null: false, default: 0

    add_index :messages, :thread_root_id
  end
end


