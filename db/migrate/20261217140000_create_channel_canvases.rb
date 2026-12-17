class CreateChannelCanvases < ActiveRecord::Migration[8.1]
  def change
    # A channel's canvas: one shared rich-text document (its body is an
    # Action Text rich text) that the channel's members edit in turn.
    # lock_version is the optimistic lock a save is checked against.
    create_table :channel_canvases do |t|
      t.references :channel, null: false, foreign_key: true, index: { unique: true }
      t.references :organization, null: false, foreign_key: true
      t.references :last_edited_by, foreign_key: { to_table: :users }
      t.integer :lock_version, null: false, default: 0
      t.timestamps
    end

    # Every save of a canvas, newest last: who saved it and which version it
    # became. Its body is an Action Text rich text too.
    create_table :channel_canvas_revisions do |t|
      t.references :channel_canvas, null: false, foreign_key: true, index: false
      t.references :editor, foreign_key: { to_table: :users }
      t.integer :version, null: false
      t.datetime :created_at, null: false
    end

    add_index :channel_canvas_revisions, [ :channel_canvas_id, :version ], unique: true,
      name: "index_channel_canvas_revisions_on_canvas_and_version"
  end
end
