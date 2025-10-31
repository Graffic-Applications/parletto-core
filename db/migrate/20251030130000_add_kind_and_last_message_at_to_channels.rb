class AddKindAndLastMessageAtToChannels < ActiveRecord::Migration[7.1]
  def change
    add_column :channels, :kind, :integer, null: false, default: 0
    add_column :channels, :last_message_at, :datetime

    add_index :channels, :kind
    add_index :channels, [:kind, :last_message_at]
  end
end



