class CreatePins < ActiveRecord::Migration[8.1]
  def change
    create_table :pins do |t|
      t.references :message, null: false, foreign_key: true, index: { unique: true }
      t.references :channel, null: false, foreign_key: true
      t.references :pinned_by, null: false, foreign_key: { to_table: :users }
      t.timestamps
    end
  end
end
