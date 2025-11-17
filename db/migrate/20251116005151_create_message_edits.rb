class CreateMessageEdits < ActiveRecord::Migration[8.1]
  def change
    create_table :message_edits do |t|
      t.references :message, null: false, foreign_key: true
      t.datetime :edited_at, null: false
      t.timestamps
    end

    add_index :message_edits, [ :message_id, :edited_at ]
  end
end
