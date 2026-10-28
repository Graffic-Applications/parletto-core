class AddDescriptionToChannels < ActiveRecord::Migration[8.1]
  def change
    add_column :channels, :description, :text
  end
end
