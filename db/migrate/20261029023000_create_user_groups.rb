class CreateUserGroups < ActiveRecord::Migration[8.1]
  def change
    create_table :user_groups do |t|
      t.references :organization, null: false, foreign_key: true, index: false
      t.string :handle, null: false
      t.string :name, null: false
      t.timestamps
    end
    add_index :user_groups, [ :organization_id, :handle ], unique: true
  end
end
