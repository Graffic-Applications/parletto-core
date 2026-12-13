class CreateUserBlocksAndContentReports < ActiveRecord::Migration[8.1]
  def change
    # "Block user": private to the blocker, across every organization the two
    # share. See UserBlock.
    create_table :user_blocks do |t|
      t.references :blocker, null: false, index: false, foreign_key: { to_table: :users }
      t.references :blocked, null: false, foreign_key: { to_table: :users }
      t.timestamps
    end
    add_index :user_blocks, [ :blocker_id, :blocked_id ], unique: true

    # "Report message" and "Report user": the organization's owners read and
    # resolve them in Settings → Reports. See ContentReport.
    create_table :content_reports do |t|
      t.references :organization, null: false, index: false, foreign_key: true
      t.references :reporter, null: false, foreign_key: { to_table: :users }
      t.references :reported_user, null: false, foreign_key: { to_table: :users }
      t.references :message, foreign_key: true
      t.text :reason
      t.string :status, null: false, default: "open"
      t.references :resolved_by, foreign_key: { to_table: :users }
      t.datetime :resolved_at
      t.timestamps
    end
    add_index :content_reports, [ :organization_id, :status, :created_at ], name: "index_content_reports_on_organization_status_created"
  end
end
