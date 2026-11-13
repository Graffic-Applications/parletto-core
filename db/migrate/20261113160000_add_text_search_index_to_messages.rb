# Message search is a case-insensitive substring match on plain_text
# (Message.matching_text), which no ordinary index can serve (PCORE-438).
#
# SQLite: an FTS5 trigram table over plain_text, external content (it stores
# only the index; the text stays in messages), kept in sync by triggers and
# filled here with 'rebuild'. db/schema.rb keeps the triggers through
# config/initializers/sqlite_schema_triggers.rb.
#
# PostgreSQL: pg_trgm and a GIN index on lower(plain_text), the expression the
# search's LIKE uses.
class AddTextSearchIndexToMessages < ActiveRecord::Migration[8.1]
  def up
    if connection.adapter_name == "PostgreSQL"
      enable_extension "pg_trgm"
      execute "CREATE INDEX index_messages_on_lower_plain_text_trgm ON messages USING gin (lower(plain_text) gin_trgm_ops)"
      return
    end

    create_virtual_table :messages_fts, :fts5,
      [ "plain_text", "content='messages'", "content_rowid='id'", "tokenize='trigram'" ]
    execute <<~SQL
      CREATE TRIGGER messages_fts_after_insert AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, plain_text) VALUES (new.id, new.plain_text);
      END
    SQL
    execute <<~SQL
      CREATE TRIGGER messages_fts_after_delete AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, plain_text) VALUES ('delete', old.id, old.plain_text);
      END
    SQL
    execute <<~SQL
      CREATE TRIGGER messages_fts_after_update AFTER UPDATE OF plain_text ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, plain_text) VALUES ('delete', old.id, old.plain_text);
        INSERT INTO messages_fts(rowid, plain_text) VALUES (new.id, new.plain_text);
      END
    SQL
    execute "INSERT INTO messages_fts(messages_fts) VALUES ('rebuild')"
  end

  def down
    if connection.adapter_name == "PostgreSQL"
      execute "DROP INDEX index_messages_on_lower_plain_text_trgm"
      return
    end

    execute "DROP TRIGGER messages_fts_after_insert"
    execute "DROP TRIGGER messages_fts_after_delete"
    execute "DROP TRIGGER messages_fts_after_update"
    drop_table :messages_fts
  end
end
