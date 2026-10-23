class AddClosingToPolls < ActiveRecord::Migration[8.1]
  def change
    add_column :polls, :closes_at, :datetime
    add_column :polls, :closed_at, :datetime
    add_index :polls, :closes_at, where: "closed_at IS NULL"
  end
end
