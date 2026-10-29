class CreateIncomingWebhooks < ActiveRecord::Migration[8.1]
  def change
    create_table :incoming_webhooks do |t|
      t.references :organization, null: false, foreign_key: true
      t.references :channel, null: false, foreign_key: true
      t.references :created_by, null: false, foreign_key: { to_table: :users }
      t.string :name, null: false
      t.string :token_digest, null: false
      t.datetime :last_used_at
      t.timestamps
    end
    add_index :incoming_webhooks, :token_digest, unique: true
  end
end
