# A channel has many documents under its Docs tab instead of one canvas.
# Every canvas becomes a document titled "Canvas" with the same id, version,
# times and history (revisions keep their ids and versions too), and the
# Action Text bodies are moved over by re-pointing their record_type. Then
# the canvas tables go.
#
# Down moves each channel's document back into its canvas. A channel can only
# have one canvas, so it stops, changing nothing, while any channel has more
# than one document: delete the others first (or restore the dump made before
# upgrading).
class MoveChannelCanvasesToChannelDocuments < ActiveRecord::Migration[8.1]
  def up
    create_table :channel_documents do |t|
      t.references :channel, null: false, foreign_key: true
      t.references :organization, null: false, foreign_key: true
      t.string :title, null: false, limit: 120
      t.references :created_by, foreign_key: { to_table: :users }
      t.references :last_edited_by, foreign_key: { to_table: :users }
      t.integer :lock_version, null: false, default: 0
      t.timestamps
    end

    create_table :channel_document_revisions do |t|
      t.references :channel_document, null: false, foreign_key: true, index: false
      t.references :editor, foreign_key: { to_table: :users }
      t.integer :version, null: false
      t.datetime :created_at, null: false
    end
    add_index :channel_document_revisions, [ :channel_document_id, :version ], unique: true,
      name: "index_channel_document_revisions_on_document_and_version"

    # The canvas didn't record who started it: whoever saved its first version
    execute <<~SQL
      INSERT INTO channel_documents (id, channel_id, organization_id, title, created_by_id, last_edited_by_id,
                                     lock_version, created_at, updated_at)
      SELECT c.id, c.channel_id, c.organization_id, 'Canvas',
             (SELECT r.editor_id FROM channel_canvas_revisions r
              WHERE r.channel_canvas_id = c.id ORDER BY r.version LIMIT 1),
             c.last_edited_by_id, c.lock_version, c.created_at, c.updated_at
      FROM channel_canvases c
    SQL
    execute <<~SQL
      INSERT INTO channel_document_revisions (id, channel_document_id, editor_id, version, created_at)
      SELECT id, channel_canvas_id, editor_id, version, created_at FROM channel_canvas_revisions
    SQL
    repoint_rich_texts("ChannelCanvas" => "ChannelDocument", "ChannelCanvasRevision" => "ChannelDocumentRevision")
    reset_ids(:channel_documents, :channel_document_revisions)

    drop_table :channel_canvas_revisions
    drop_table :channel_canvases
  end

  def down
    crowded = select_value(<<~SQL).to_i
      SELECT COUNT(*) FROM (SELECT channel_id FROM channel_documents GROUP BY channel_id HAVING COUNT(*) > 1) crowded
    SQL
    if crowded.positive?
      raise ActiveRecord::IrreversibleMigration,
        "#{crowded} channel(s) have more than one document, and a channel had only one canvas. " \
        "Delete the extra documents first, or restore the database dump made before the upgrade."
    end

    create_table :channel_canvases do |t|
      t.references :channel, null: false, foreign_key: true, index: { unique: true }
      t.references :organization, null: false, foreign_key: true
      t.references :last_edited_by, foreign_key: { to_table: :users }
      t.integer :lock_version, null: false, default: 0
      t.timestamps
    end

    create_table :channel_canvas_revisions do |t|
      t.references :channel_canvas, null: false, foreign_key: true, index: false
      t.references :editor, foreign_key: { to_table: :users }
      t.integer :version, null: false
      t.datetime :created_at, null: false
    end
    add_index :channel_canvas_revisions, [ :channel_canvas_id, :version ], unique: true,
      name: "index_channel_canvas_revisions_on_canvas_and_version"

    # The title and who started it have nowhere to go
    execute <<~SQL
      INSERT INTO channel_canvases (id, channel_id, organization_id, last_edited_by_id, lock_version, created_at, updated_at)
      SELECT id, channel_id, organization_id, last_edited_by_id, lock_version, created_at, updated_at
      FROM channel_documents
    SQL
    execute <<~SQL
      INSERT INTO channel_canvas_revisions (id, channel_canvas_id, editor_id, version, created_at)
      SELECT id, channel_document_id, editor_id, version, created_at FROM channel_document_revisions
    SQL
    repoint_rich_texts("ChannelDocument" => "ChannelCanvas", "ChannelDocumentRevision" => "ChannelCanvasRevision")
    reset_ids(:channel_canvases, :channel_canvas_revisions)

    drop_table :channel_document_revisions
    drop_table :channel_documents
  end

  private

  def repoint_rich_texts(types)
    types.each do |from, to|
      execute "UPDATE action_text_rich_texts SET record_type = #{quote(to)} WHERE record_type = #{quote(from)}"
    end
  end

  # PostgreSQL's id sequences don't see rows inserted with their ids
  def reset_ids(*tables)
    return unless connection.respond_to?(:reset_pk_sequence!)

    tables.each { |table| connection.reset_pk_sequence!(table.to_s) }
  end
end
