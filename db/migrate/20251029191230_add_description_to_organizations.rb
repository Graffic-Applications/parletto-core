class AddDescriptionToOrganizations < ActiveRecord::Migration[8.1]
  def change
    add_column :organizations, :description, :text
  end
end
