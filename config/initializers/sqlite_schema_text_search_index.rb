# db/schema.rb can describe SQLite's messages_fts table but not the triggers
# that keep it in sync, and PostgreSQL (Pro loads this same schema.rb) has
# neither virtual tables nor that table. So on SQLite the dump leaves
# messages_fts out and ends with a call that builds message search's index for
# whichever database loads it (PCORE-438).
module SqliteSchemaTextSearchIndex
  private
    def ignored?(table_name)
      table_name == Message::TextSearchIndex::TABLE || super
    end

    def virtual_tables(stream)
      super
      return unless @connection.virtual_table_exists?(Message::TextSearchIndex::TABLE)

      stream.puts
      stream.puts "  # Message search's index: an FTS5 table and triggers on SQLite, pg_trgm on PostgreSQL"
      stream.puts "  Message::TextSearchIndex.create(connection)"
    end
end

ActiveSupport.on_load(:active_record_sqlite3adapter) do
  ActiveRecord::ConnectionAdapters::SQLite3::SchemaDumper.prepend(SqliteSchemaTextSearchIndex)
end
