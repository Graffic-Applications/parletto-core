class CreateAuditEvents < ActiveRecord::Migration[8.1]
  def change
    create_table :audit_events do |t|
      t.references :organization, null: false, foreign_key: true, index: false
      t.references :actor, null: false, foreign_key: { to_table: :users }
      t.string :action, null: false
      t.string :target_type
      t.bigint :target_id
      t.json :metadata, null: false, default: {}
      t.datetime :created_at, null: false
    end
    add_index :audit_events, [ :organization_id, :created_at, :id ]
  end
end
