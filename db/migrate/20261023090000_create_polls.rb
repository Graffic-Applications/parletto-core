class CreatePolls < ActiveRecord::Migration[8.1]
  def change
    create_table :polls do |t|
      t.references :message, null: false, foreign_key: { on_delete: :cascade }, index: { unique: true }
      t.string :question, null: false
      t.timestamps
    end

    create_table :poll_options do |t|
      t.references :poll, null: false, foreign_key: { on_delete: :cascade }
      t.string :text, null: false
      t.integer :position, null: false, default: 0
      t.timestamps
    end

    create_table :poll_votes do |t|
      t.references :poll, null: false, foreign_key: { on_delete: :cascade }
      t.references :poll_option, null: false, foreign_key: { on_delete: :cascade }
      t.references :user, null: false, foreign_key: { on_delete: :cascade }
      t.timestamps
    end
    add_index :poll_votes, [ :poll_id, :user_id ], unique: true
  end
end
