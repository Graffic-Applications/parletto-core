class CreateOutgoingWebhooks < ActiveRecord::Migration[8.1]
  def change
    # Sends new messages of chosen public channels to a URL (PCORE-272)
    create_table :outgoing_webhooks do |t|
      t.references :organization, null: false, foreign_key: true
      t.references :created_by, null: false, foreign_key: { to_table: :users }
      t.string :name, null: false
      t.string :url, null: false
      # Sent with every request so the receiver can check it; encrypted
      t.text :token, null: false
      t.text :trigger_words
      t.integer :last_status
      t.string :last_error
      t.datetime :last_error_at
      t.datetime :last_delivered_at
      t.integer :consecutive_failures, default: 0, null: false
      t.datetime :disabled_at
      t.timestamps
    end

    create_table :outgoing_webhook_channels do |t|
      t.references :outgoing_webhook, null: false, foreign_key: true
      t.references :channel, null: false, foreign_key: true
      t.timestamps
    end
    add_index :outgoing_webhook_channels, [ :outgoing_webhook_id, :channel_id ], unique: true,
      name: "index_outgoing_webhook_channels_unique"
  end
end
