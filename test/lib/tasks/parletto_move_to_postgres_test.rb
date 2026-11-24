require "test_helper"
require "rake"

# The round trip needs PostgreSQL as the app's database, so it runs under
# bin/ci-pg. bin/ci (SQLite) checks only that the task refuses to run there.
# bin/upgrade-test HEAD sqlite-to-pg moves a seeded install end to end.
class ParlettoMoveToPostgresTaskTest < ActionDispatch::IntegrationTest
  Source = Parletto::MoveToPostgres::SourceRecord
  # The SQLite file is written and read on separate connections, so no test
  # transaction may hold its rows back
  use_transactional_tests_for_database Source::CONFIG_NAME.to_sym, false

  setup do
    Rails.application.load_tasks unless Rake::Task.task_defined?("parletto:db:move_to_postgres")
    @dir = Dir.mktmpdir("move-to-postgres")
    @sqlite_path = File.join(@dir, "production.sqlite3")
  end

  teardown do
    ENV.delete("SQLITE_DATABASE")
    Source.remove_connection
    FileUtils.rm_rf(@dir)
  end

  def postgres?
    ActiveRecord::Base.connection.adapter_name == "PostgreSQL"
  end

  def invoke
    Rake::Task["parletto:db:move_to_postgres"].reenable
    Rake::Task["parletto:db:move_to_postgres"].invoke
  end

  # Runs a task that is expected to abort and returns [SystemExit, stderr].
  def run_failing_task
    error = nil
    _, err = capture_io do
      error = assert_raises(SystemExit) { invoke }
    end
    [ error, err ]
  end

  def tables
    ActiveRecord::Base.connection.tables - Parletto::MoveToPostgres::SKIPPED_TABLES
  end

  # Every row of every table, with each value cast by its column type
  def snapshot
    tables.sort.to_h do |table|
      model = Parletto::MoveToPostgres.bare_model(ActiveRecord::Base, table)
      [ table, model.order(:id).map(&:attributes) ]
    end
  end

  # A SQLite file with db/schema.rb loaded, as db:prepare makes it, holding
  # every row the app's database has now, written with SQLite's column types.
  def write_sqlite_copy(rows_by_table)
    Source.connect(@sqlite_path, readonly: false)
    Source.with_connection do |sqlite|
      ActiveRecord::Tasks::DatabaseTasks.stub(:migration_connection_pool, Source.connection_pool) do
        ActiveRecord::Tasks::DatabaseTasks.stub(:migration_connection, sqlite) do
          ActiveRecord::Migration.suppress_messages { load Rails.root.join("db/schema.rb").to_s }
        end
      end
      sqlite.disable_referential_integrity do
        rows_by_table.each do |table, rows|
          next if rows.empty?

          Parletto::MoveToPostgres.bare_model(Source, table).insert_all!(rows, returning: false, record_timestamps: false)
        end
      end
    end
    Source.remove_connection
  end

  test "refuses to run unless DATABASE_URL points at PostgreSQL" do
    skip "bin/ci-pg runs the task against PostgreSQL" if postgres?

    FileUtils.touch(@sqlite_path)
    ENV["SQLITE_DATABASE"] = @sqlite_path
    error, err = run_failing_task

    assert_equal 1, error.status
    assert_includes err, "DATABASE_URL points at SQLite, not PostgreSQL"
  end

  test "says which file is missing" do
    ENV["SQLITE_DATABASE"] = File.join(@dir, "nope.sqlite3")
    _, err = run_failing_task

    assert_includes err, "#{@dir}/nope.sqlite3 not found. Set SQLITE_DATABASE"
  end

  test "copies every row of a SQLite install into PostgreSQL, ids and sequences included" do
    skip "needs PostgreSQL as the app's database: run bin/ci-pg" unless postgres?

    alice = users(:one)
    bob = users(:two)
    channel = channels(:one)
    root = channel.messages.create!(user: alice, content: "<div>Plans for <strong>Friday</strong> 🎉</div>")
    reply = channel.messages.create!(user: bob, thread_root: root, also_in_channel: true, content: "<div>Count me in</div>")
    channel.messages.create!(user: alice, forwarded_message_id: reply.id, content: "<div>Forwarded</div>")
    # Non-default values, so the columns are seen to carry over
    joined = channel.messages.create!(user: bob, content: "<div>Bob joined</div>").tap { |message| message.update_columns(kind: "system_join") }
    channel.organization.update_columns(join_messages_enabled: false)
    Reaction.create!(message: root, user: bob, emoji: "👍")
    SavedMessage.create!(user: alice, message: root)
    PushSubscription.create!(user: alice, endpoint: "https://push.example.test/#{SecureRandom.hex(8)}",
      p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
      auth: "tBHItJI5svbpez7KI4CCXg", user_agent: "Firefox", last_used_at: Time.utc(2026, 11, 1, 12, 30, 45.123456r))
    channel.organization.icon.attach(io: file_fixture("avatar.png").open, filename: "icon.png", content_type: "image/png")
    AuditEvent.create!(organization: channel.organization, actor: alice, action: "two_factor_disabled", metadata: { "by" => "operator", "n" => 2 })

    before = snapshot
    %w[users channels messages action_text_rich_texts reactions saved_messages push_subscriptions
       active_storage_blobs active_storage_attachments audit_events].each do |table|
      assert before.fetch(table).any?, "seeded no #{table}"
    end
    write_sqlite_copy(before)
    # As db:prepare leaves it: no rows, and every sequence back at 1
    empty_database
    tables.each { |table| ActiveRecord::Base.connection.reset_pk_sequence!(table) }

    ENV["SQLITE_DATABASE"] = @sqlite_path
    exit = nil
    out, err = capture_io do
      invoke
    rescue SystemExit => e
      exit = e
    end
    assert_nil exit, "the task failed: #{err}"

    assert_includes out, "Copied #{before.values.sum(&:size)} rows in #{tables.size} tables from #{@sqlite_path}."
    assert_includes out, "messages: #{before.fetch("messages").size}"
    after = snapshot
    tables.each { |table| assert_equal before.fetch(table), after.fetch(table), "#{table} differs after the move" }
    assert_equal Time.utc(2026, 11, 1, 12, 30, 45.123456r), PushSubscription.sole.last_used_at
    assert_equal({ "by" => "operator", "n" => 2 }, AuditEvent.last.metadata)
    assert_equal "image/png", channel.organization.reload.icon.content_type
    assert_not channel.organization.join_messages_enabled
    assert_equal "system_join", joined.reload.kind

    # New rows continue after the largest copied id
    max_message_id = before.fetch("messages").map { |row| row["id"] }.max
    assert_operator channel.messages.create!(user: bob, content: "<div>After the move</div>").id, :>, max_message_id
    assert_operator User.create!(name: "New", email: "new@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42").id, :>, before.fetch("users").map { |row| row["id"] }.max

    # The app reads the copy: the thread and search work as before
    assert_equal [ reply ], root.reload.replies.to_a
    assert_equal 1, root.replies_count
    assert_includes Message.matching_text("friday").to_a, root
    log_in_as alice
    get api_v1_channel_messages_path(channel), as: :json
    assert_response :success
    assert_includes response.body, "Plans for"
  end

  test "refuses a PostgreSQL database that already has rows, and one at other migrations" do
    skip "needs PostgreSQL as the app's database: run bin/ci-pg" unless postgres?

    write_sqlite_copy({})
    ENV["SQLITE_DATABASE"] = @sqlite_path
    _, err = run_failing_task
    assert_match(/PostgreSQL already has rows in .*users/, err)

    Source.connect(@sqlite_path, readonly: false)
    Source.with_connection { |sqlite| sqlite.execute("DELETE FROM schema_migrations WHERE version = (SELECT MAX(version) FROM schema_migrations)") }
    Source.remove_connection
    _, err = run_failing_task
    assert_includes err, "SQLite and PostgreSQL are at different migrations (0 only in SQLite, 1 only in PostgreSQL)"
  end

  test "rolls the whole copy back when the row counts differ" do
    skip "needs PostgreSQL as the app's database: run bin/ci-pg" unless postgres?

    write_sqlite_copy(snapshot)
    empty_database
    mover = Parletto::MoveToPostgres.new(sqlite_path: @sqlite_path, out: StringIO.new)
    mover.define_singleton_method(:count) { |connection, table| table == "messages" && connection.adapter_name == "PostgreSQL" ? -1 : super(connection, table) }

    error = assert_raises(Parletto::MoveToPostgres::Error) { mover.run }

    assert_match(/row counts differ, nothing was moved: messages \d+ in SQLite, -1 in PostgreSQL/, error.message)
    assert_equal 0, User.count
    assert_equal 0, Message.count
  end
end
