class CreateSavedMessages < ActiveRecord::Migration[8.1]
  def change
    create_table :saved_messages do |t|
      t.references :user, null: false, foreign_key: true, index: false
      t.references :message, null: false, foreign_key: true
      t.timestamps
    end
    add_index :saved_messages, [ :user_id, :message_id ], unique: true
  end
end
