class CreateCustomEmojis < ActiveRecord::Migration[8.1]
  def change
    create_table :custom_emojis do |t|
      t.references :organization, null: false, foreign_key: true
      t.references :created_by, null: false, foreign_key: { to_table: :users }
      t.string :name, null: false
      t.timestamps
    end
    add_index :custom_emojis, [ :organization_id, :name ], unique: true
  end
end
