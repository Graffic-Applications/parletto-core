# The one-click reactions the user chose (PCORE-866): a JSON array of emoji,
# "👍" or ":name:"; null shows the most recent ones
class AddQuickReactionsToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :quick_reactions, :string
  end
end
