# db/schema.rb has no place for triggers, so on SQLite db:schema:load (fresh
# installs, the test database) would leave out the ones that keep the
# messages_fts search index in sync (PCORE-438). This writes each trigger
# into schema.rb as an execute, after the virtual tables they refer to.
module SqliteSchemaTriggers
  private
    def virtual_tables(stream)
      super

      triggers = @connection.select_rows(<<~SQL, "SCHEMA")
        SELECT name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name
      SQL
      return if triggers.empty?

      stream.puts
      stream.puts "  # Triggers defined in this database (config/initializers/sqlite_schema_triggers.rb)."
      triggers.each do |_name, sql|
        stream.puts "  execute <<~SQL"
        sql.each_line { |line| stream.puts "    #{line.rstrip}".rstrip }
        stream.puts "  SQL"
      end
    end
end

ActiveSupport.on_load(:active_record_sqlite3adapter) do
  ActiveRecord::ConnectionAdapters::SQLite3::SchemaDumper.prepend(SqliteSchemaTriggers)
end
