class AddAppNameToMessages < ActiveRecord::Migration[8.1]
  def change
    # The incoming webhook's name a message was posted under (PCORE-229)
    add_column :messages, :app_name, :string
  end
end
