class CreateNotificationKeywords < ActiveRecord::Migration[8.1]
  def change
    create_table :notification_keywords do |t|
      t.references :user, null: false, foreign_key: true, index: false
      t.string :keyword, null: false, limit: 40
      t.timestamps
    end
    add_index :notification_keywords, [ :user_id, :keyword ], unique: true
  end
end
