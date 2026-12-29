# Comments on a stretch of a channel document's text, as in Google Docs: a
# thread anchored to the quoted text (and its place in the document's
# displayed text), with its comments. Resolving a thread hides it.
class CreateDocumentCommentThreads < ActiveRecord::Migration[8.1]
  def change
    create_table :document_comment_threads do |t|
      t.references :channel_document, null: false, foreign_key: true
      t.references :author, foreign_key: { to_table: :users }
      t.text :quoted_text, null: false
      t.integer :start_offset, null: false
      t.integer :end_offset, null: false
      t.datetime :resolved_at
      t.references :resolved_by, foreign_key: { to_table: :users }
      t.timestamps
    end

    create_table :document_comments do |t|
      t.references :document_comment_thread, null: false, foreign_key: true
      t.references :author, foreign_key: { to_table: :users }
      t.text :body, null: false
      t.timestamps
    end
  end
end
