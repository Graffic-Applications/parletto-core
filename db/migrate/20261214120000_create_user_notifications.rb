class CreateUserNotifications < ActiveRecord::Migration[8.1]
  def change
    # The notification inbox (bell in the org rail): one row per thing to
    # tell a user about outside any organization, for now an invitation to
    # join another organization. See UserNotification. The foreign keys
    # clean up in the database too, so an older release that knows nothing
    # of this table can still delete users and invitations after a rollback.
    create_table :user_notifications do |t|
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.string :kind, null: false
      t.references :organization_invitation, foreign_key: { on_delete: :cascade }
      t.datetime :read_at
      t.timestamps
    end
    add_index :user_notifications, [ :user_id, :organization_invitation_id ], unique: true, name: "index_user_notifications_on_user_and_invitation"
  end
end
