require "tsort"

module Parletto
  # Copies an install's main SQLite database into PostgreSQL, for
  # bin/rails parletto:db:move_to_postgres (PCORE-530). bin/restore can't do
  # this: a SQLite backup is a database file, not SQL, and SQLite stores
  # booleans as 0/1, times as text and message search as an FTS5 table.
  #
  # The target is the app's own database, which DATABASE_URL points at
  # PostgreSQL. It must be migrated (db:prepare) to the same migrations as the
  # SQLite file and empty. The SQLite file is opened read-only and never
  # changed, so it stays the way back.
  #
  # Every table of the target is copied in foreign-key order (rows in id order,
  # so a message forwarded from an older one comes after it), in one
  # transaction. Values are read and written with each column's type and no
  # model code, so ids, timestamps, JSON and encrypted columns arrive as stored.
  # Then each table's id sequence is set past its largest id and the rows are
  # counted on both sides; any difference rolls the whole copy back. Message
  # search's index on PostgreSQL is built by db:prepare and fills itself.
  class MoveToPostgres
    Error = Class.new(StandardError)

    # The SQLite side: its own connection, so the app's stays on PostgreSQL
    class SourceRecord < ActiveRecord::Base
      self.abstract_class = true

      # Named, so tests can keep it out of their transactions
      # (use_transactional_tests_for_database CONFIG_NAME, false)
      CONFIG_NAME = "move_to_postgres_source"

      def self.connect(path, readonly: true)
        establish_connection(ActiveRecord::DatabaseConfigurations::HashConfig.new(
          Rails.env, CONFIG_NAME, adapter: "sqlite3", database: path.to_s, readonly: readonly
        ))
      end
    end

    BATCH_SIZE = 1000
    SKIPPED_TABLES = %w[ schema_migrations ar_internal_metadata ].freeze

    attr_reader :counts

    # A model on base's connection with only the table's columns: no
    # callbacks, STI or encryption. Its attribute types read SQLite's stored
    # values, and insert_all! writes them with PostgreSQL's column types.
    def self.bare_model(base, table)
      Class.new(base) do
        self.table_name = table
        self.inheritance_column = nil
        define_singleton_method(:name) { "#{base.name}(#{table})" }
      end
    end

    def initialize(sqlite_path:, target: ActiveRecord::Base, out: $stdout)
      @sqlite_path = sqlite_path.to_s
      @target_class = target
      @out = out
      @counts = {}
    end

    def run
      raise Error, "#{@sqlite_path} not found. Set SQLITE_DATABASE to the SQLite file to copy." unless File.file?(@sqlite_path)

      @target_class.with_connection do |target|
        raise Error, "DATABASE_URL points at #{target.adapter_name}, not PostgreSQL. See \"Move from SQLite to PostgreSQL\" in README.md." unless target.adapter_name == "PostgreSQL"

        SourceRecord.connect(@sqlite_path)
        SourceRecord.with_connection do |source|
          check!(source, target)
          # requires_new: a savepoint inside a test's transaction, so a failed
          # copy rolls back there too
          target.transaction(requires_new: true) do
            tables(target).each { |table| copy(source, target, table) }
            verify!(source, target)
          end
        end
      end
      @out.puts "Copied #{counts.values.sum} rows in #{counts.size} tables from #{@sqlite_path}."
      self
    ensure
      SourceRecord.remove_connection
    end

    private
      def check!(source, target)
        source_versions = versions(source)
        target_versions = versions(target)
        raise Error, "#{@sqlite_path} has no schema_migrations table: is it Parletto's production.sqlite3?" if source_versions.nil?
        raise Error, "PostgreSQL has no tables yet. Run bin/rails db:prepare first." if target_versions.nil?
        unless source_versions == target_versions
          raise Error, "SQLite and PostgreSQL are at different migrations " \
            "(#{(source_versions - target_versions).size} only in SQLite, #{(target_versions - source_versions).size} only in PostgreSQL). " \
            "Run the same Parletto version on both: start it on SQLite once so db:prepare migrates it, then move."
        end

        tables(target).each do |table|
          raise Error, "#{@sqlite_path} has no #{table} table." unless source.table_exists?(table)
          missing = target.columns(table).map(&:name) - source.columns(table).map(&:name)
          raise Error, "#{@sqlite_path} has no #{missing.join(", ")} in #{table}." if missing.any?
        end

        filled = tables(target).select { |table| count(target, table).positive? }
        raise Error, "PostgreSQL already has rows in #{filled.join(", ")}. Move into an empty database, as made by bin/rails db:prepare." if filled.any?
      end

      def versions(connection)
        return unless connection.table_exists?("schema_migrations")

        connection.select_values("SELECT version FROM schema_migrations").map(&:to_s).sort
      end

      # The target's tables, each after the tables its foreign keys point at
      def tables(target)
        @tables ||= begin
          names = target.tables - SKIPPED_TABLES
          dependencies = names.index_with do |table|
            target.foreign_keys(table).map(&:to_table).uniq - [ table ]
          end
          each_node = ->(&block) { dependencies.each_key(&block) }
          each_child = ->(table, &block) { dependencies.fetch(table).each(&block) }
          TSort.tsort(each_node, each_child)
        rescue TSort::Cyclic => e
          raise Error, "foreign keys form a cycle, so no table can go first: #{e.message}"
        end
      end

      def copy(source, target, table)
        columns = target.columns(table).map(&:name)
        source_model = self.class.bare_model(SourceRecord, table)
        primary_key = target.primary_key(table)
        model = self.class.bare_model(@target_class, table)
        order = primary_key ? [ primary_key ] : columns
        select = "SELECT #{columns.map { |c| source.quote_column_name(c) }.join(", ")} FROM #{source.quote_table_name(table)}"
        order_by = " ORDER BY #{order.map { |c| source.quote_column_name(c) }.join(", ")}"

        copied = 0
        last_id = nil
        loop do
          sql = select.dup
          sql << " WHERE #{source.quote_column_name(primary_key)} > #{source.quote(last_id)}" if primary_key && last_id
          sql << order_by << " LIMIT #{BATCH_SIZE}"
          sql << " OFFSET #{copied}" unless primary_key
          rows = source.select_rows(sql).map do |values|
            columns.zip(values).to_h { |column, value| [ column, source_model.type_for_attribute(column).deserialize(value) ] }
          end
          break if rows.empty?

          model.insert_all!(rows, returning: false, record_timestamps: false)
          copied += rows.size
          last_id = rows.last[primary_key] if primary_key
          break if rows.size < BATCH_SIZE
        end
        target.reset_pk_sequence!(table) if primary_key
        counts[table] = copied
        @out.puts "#{table}: #{copied}"
      rescue ActiveRecord::StatementInvalid, ActiveRecord::RecordNotUnique => e
        raise Error, "copying #{table} failed, nothing was moved: #{e.message}"
      end

      def verify!(source, target)
        wrong = tables(target).filter_map do |table|
          before = count(source, table)
          after = count(target, table)
          "#{table} #{before} in SQLite, #{after} in PostgreSQL" unless before == after
        end
        raise Error, "row counts differ, nothing was moved: #{wrong.join("; ")}" if wrong.any?
      end

      def count(connection, table)
        connection.select_value("SELECT COUNT(*) FROM #{connection.quote_table_name(table)}").to_i
      end

  end
end
