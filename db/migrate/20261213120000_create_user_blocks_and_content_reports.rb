class CreateUserBlocksAndContentReports < ActiveRecord::Migration[8.1]
  def change
    # "Block user": private to the blocker, across every organization the two
    # share. See UserBlock. The foreign keys clean up in the database too, so
    # v0.1.5, which knows nothing of these tables, can still delete users,
    # channels and organizations after a rollback.
    create_table :user_blocks do |t|
      t.references :blocker, null: false, index: false, foreign_key: { to_table: :users, on_delete: :cascade }
      t.references :blocked, null: false, foreign_key: { to_table: :users, on_delete: :cascade }
      t.timestamps
    end
    add_index :user_blocks, [ :blocker_id, :blocked_id ], unique: true

    # "Report message" and "Report user": the organization's owners read and
    # resolve them in Settings → Reports. See ContentReport.
    create_table :content_reports do |t|
      t.references :organization, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :reporter, null: false, foreign_key: { to_table: :users, on_delete: :cascade }
      t.references :reported_user, null: false, foreign_key: { to_table: :users, on_delete: :cascade }
      t.references :message, foreign_key: { on_delete: :nullify }
      t.text :reason
      t.string :status, null: false, default: "open"
      t.references :resolved_by, foreign_key: { to_table: :users, on_delete: :nullify }
      t.datetime :resolved_at
      t.timestamps
    end
    add_index :content_reports, [ :organization_id, :status, :created_at ], name: "index_content_reports_on_organization_status_created"
  end
end
