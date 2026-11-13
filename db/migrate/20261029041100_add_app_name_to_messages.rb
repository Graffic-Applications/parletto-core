class AddAppNameToMessages < ActiveRecord::Migration[8.1]
  def change
    # The incoming webhook's name a message was posted under
    add_column :messages, :app_name, :string
  end
end
