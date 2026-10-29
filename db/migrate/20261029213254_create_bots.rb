class CreateBots < ActiveRecord::Migration[8.1]
  def change
    # A bot posts as its own user row (PCORE-254), which never logs in
    add_column :users, :bot, :boolean, default: false, null: false

    create_table :bots do |t|
      t.references :organization, null: false, foreign_key: true
      t.references :user, null: false, foreign_key: true, index: { unique: true }
      t.references :created_by, null: false, foreign_key: { to_table: :users }
      t.string :name, null: false
      t.string :token_digest, null: false
      t.string :token_prefix, null: false
      t.datetime :last_used_at
      t.datetime :revoked_at
      t.timestamps
    end
    add_index :bots, :token_digest, unique: true
  end
end
