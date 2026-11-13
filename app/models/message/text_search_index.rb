# The index behind Message.matching_text's case-insensitive substring search
# (PCORE-438). Created by migration 20261113160000 and, because db/schema.rb
# can't describe it, by a call in schema.rb that
# config/initializers/sqlite_schema_text_search_index.rb writes. Safe to run
# again.
#
# SQLite: messages_fts, an FTS5 trigram table over plain_text with external
# content (it stores only the index; the text stays in messages), kept in sync
# by triggers and filled with 'rebuild'.
#
# PostgreSQL: pg_trgm and a GIN index on lower(plain_text), the expression the
# search's LIKE uses.
module Message::TextSearchIndex
  TABLE = "messages_fts"
  TRIGGERS = %w[messages_fts_after_insert messages_fts_after_delete messages_fts_after_update].freeze
  PG_INDEX = "index_messages_on_lower_plain_text_trgm"

  def self.create(connection)
    if connection.adapter_name == "PostgreSQL"
      connection.enable_extension "pg_trgm"
      connection.execute "CREATE INDEX IF NOT EXISTS #{PG_INDEX} ON messages USING gin (lower(plain_text) gin_trgm_ops)"
      return
    end

    return if connection.virtual_table_exists?(TABLE)

    connection.create_virtual_table TABLE, :fts5,
      [ "plain_text", "content='messages'", "content_rowid='id'", "tokenize='trigram'" ]
    connection.execute <<~SQL
      CREATE TRIGGER messages_fts_after_insert AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, plain_text) VALUES (new.id, new.plain_text);
      END
    SQL
    connection.execute <<~SQL
      CREATE TRIGGER messages_fts_after_delete AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, plain_text) VALUES ('delete', old.id, old.plain_text);
      END
    SQL
    connection.execute <<~SQL
      CREATE TRIGGER messages_fts_after_update AFTER UPDATE OF plain_text ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, plain_text) VALUES ('delete', old.id, old.plain_text);
        INSERT INTO messages_fts(rowid, plain_text) VALUES (new.id, new.plain_text);
      END
    SQL
    connection.execute "INSERT INTO messages_fts(messages_fts) VALUES ('rebuild')"
  end

  # Leaves the pg_trgm extension, which other indexes may use
  def self.drop(connection)
    if connection.adapter_name == "PostgreSQL"
      connection.execute "DROP INDEX IF EXISTS #{PG_INDEX}"
      return
    end

    TRIGGERS.each { |name| connection.execute "DROP TRIGGER IF EXISTS #{name}" }
    connection.execute "DROP TABLE IF EXISTS #{TABLE}"
  end
end
