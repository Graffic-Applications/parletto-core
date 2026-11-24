class CreateFeedbackItems < ActiveRecord::Migration[8.1]
  def change
    # "Send feedback" in the user menu; server admins read it in Settings →
    # Server health and with bin/rails parletto:feedback:list
    create_table :feedback_items do |t|
      t.references :user, null: false, foreign_key: true
      t.references :organization, foreign_key: true
      t.text :body, null: false
      t.string :page_url, limit: 2048
      t.string :app_version
      t.string :revision
      t.string :user_agent
      t.timestamps
    end
    add_index :feedback_items, :created_at
  end
end
