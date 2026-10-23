class AddShowLinkPreviewsToUsers < ActiveRecord::Migration[8.1]
  def change
    add_column :users, :show_link_previews, :boolean, default: true, null: false
  end
end
