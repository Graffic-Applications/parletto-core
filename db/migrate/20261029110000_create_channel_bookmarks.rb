class CreateChannelBookmarks < ActiveRecord::Migration[8.1]
  def change
    create_table :channel_bookmarks do |t|
      t.references :channel, null: false, foreign_key: true, index: false
      t.references :created_by, null: false, foreign_key: { to_table: :users }
      t.string :title, null: false
      t.string :url, null: false, limit: 2048
      t.integer :position, null: false, default: 0
      t.timestamps
    end
    add_index :channel_bookmarks, [ :channel_id, :position ]
  end
end
