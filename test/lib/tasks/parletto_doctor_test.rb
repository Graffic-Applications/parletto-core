require "test_helper"
require "rake"

class ParlettoDoctorTaskTest < ActiveSupport::TestCase
  QueueProcess = Struct.new(:kind, :last_heartbeat_at, :created_at, keyword_init: true)
  MIGRATED = Struct.new(:pending_migration_versions).new([])
  PENDING = Struct.new(:pending_migration_versions).new([ 20261119153000, 20261119140000 ])

  # What a server with mail set up has in its environment
  SMTP_ENV = { "SMTP_ADDRESS" => "smtp.example.net", "SMTP_USERNAME" => "parletto",
               "SMTP_PASSWORD" => "secret", "SMTP_FROM" => "chat@example.net" }.freeze

  # A doctor built without the helper below would ask GitHub for real; the
  # suite-wide NoNetwork tripwire (test/test_helpers/no_network.rb) fails it.
  setup do
    Rails.application.load_tasks unless Rake::Task.task_defined?("parletto:doctor")
  end

  # A doctor with the given environment, plenty of disk space, reachable
  # push services and this version as the latest release, so results do not
  # depend on the machine running the tests and nothing connects to the network.
  # push_services: false keeps the real check, for tests that stub Socket.tcp.
  def doctor(env: SMTP_ENV, push_services: true, **options)
    Parletto::Doctor.new(env: env, **options).tap do |doctor|
      doctor.define_singleton_method(:free_bytes) { |_path| 50.gigabytes }
      doctor.define_singleton_method(:push_service_reachable?) { |_host| true } if push_services
      doctor.define_singleton_method(:latest_release_tag) { "v#{Parletto::VERSION}" }
    end
  end

  # Runs the rake task with the given doctor. Returns [stdout, SystemExit or nil].
  def run_task(doctor)
    error = nil
    out, = capture_io do
      Parletto::Doctor.stub(:new, doctor) do
        Rake::Task["parletto:doctor"].reenable
        Rake::Task["parletto:doctor"].invoke
      rescue SystemExit => e
        error = e
      end
    end
    [ out, error ]
  end

  def line(doctor, name)
    doctor.results.find { |r| r.name == name }
  end

  def with_default_url_options(options)
    previous = ActionMailer::Base.default_url_options
    ActionMailer::Base.default_url_options = options
    yield
  ensure
    ActionMailer::Base.default_url_options = previous
  end

  def with_migration_context(context, &block)
    ActiveRecord::Base.connection_pool.stub(:migration_context, context, &block)
  end

  def with_recurring_schedule(yaml)
    file = Tempfile.new([ "recurring", ".yml" ])
    file.write(yaml)
    file.close
    yield file.path
  ensure
    file&.unlink
  end

  test "the header names the release on a release build" do
    Parletto.stub(:version, Parletto::VERSION) do
      Parletto.stub(:revision, "9f9baa1") do
        assert_equal "Parletto #{Parletto::VERSION} (9f9baa1)", doctor.header.second
      end
    end
  end

  test "the header marks a build of main after the release" do
    Parletto.stub(:version, "#{Parletto::VERSION}+unreleased") do
      Parletto.stub(:revision, nil) do
        assert_equal "Parletto #{Parletto::VERSION}+unreleased: #{Parletto::VERSION} plus unreleased changes", doctor.header.second
      end
    end
  end

  test "the header names the runtimes, the database, the architecture and the install method" do
    d = doctor
    d.define_singleton_method(:in_container?) { false }
    Parletto.stub(:build_info, { "node" => "v20.19.2" }) do
      database = if ActiveRecord::Base.connection.adapter_name.match?(/sqlite/i)
        "SQLite #{ActiveRecord::Base.connection.select_value("SELECT sqlite_version()")}"
      else
        "PostgreSQL #{ActiveRecord::Base.connection.select_value("SHOW server_version")}"
      end
      assert_equal "Ruby #{RUBY_VERSION}, Rails #{Rails.version}, Node v20.19.2 (build), #{database}", d.header.third
    end
    assert_equal "#{Etc.uname[:machine]}, from source", d.header.fourth
  end

  test "the install method tells Compose, Kamal and docker run apart" do
    assert_equal "Docker Compose", doctor(env: { "PARLETTO_INSTALL" => "compose" }).send(:install_method)
    assert_equal "Kamal", doctor(env: { "KAMAL_CONTAINER_NAME" => "parletto-web-abc" }).send(:install_method)
    in_docker = doctor(env: {})
    in_docker.define_singleton_method(:in_container?) { true }
    assert_equal "Docker (docker run)", in_docker.send(:install_method)
  end

  test "redacts email addresses by default and shows them with REDACT=0" do
    out, = with_migration_context(MIGRATED) { run_task(doctor(env: SMTP_ENV.merge("SMTP_PASSWORD" => "hunter2-smtp"))) }

    assert_match(/^OK    Mail +SMTP server smtp\.example\.net:587, sending from c\*\*\*@example\.net\.$/, out)
    assert_not_includes out, "chat@example.net"
    assert_not_includes out, "hunter2-smtp"
    assert_match(/^Email addresses are redacted \(REDACT=0 shows them\)/, out)

    out, = with_migration_context(MIGRATED) { run_task(doctor(env: SMTP_ENV.merge("REDACT" => "0"))) }
    assert_match(/sending from chat@example\.net\.$/, out)
  end

  test "prints OK for every check and exits 0 on a healthy install" do
    out, error = with_migration_context(MIGRATED) { run_task(doctor) }

    assert_nil error
    assert_match(/\AParletto doctor \(test\)\n/, out)
    assert_match(/^Parletto #{Regexp.escape(Parletto.full_version)}/, out)
    checks = %w[Version Credentials Host Mail HTTPS Push Uploads Disk\ space Migrations Jobs]
    # The doctor only checks database files and integrity on SQLite.
    checks += %w[Databases Integrity] if ActiveRecord::Base.connection.adapter_name.match?(/sqlite/i)
    checks.each do |name|
      assert_match(/^OK    #{name} /, out)
    end
    assert_no_match(/^(WARN|FAIL)/, out)
    assert_match(/^All checks passed\.$/, out)
  end

  test "warns without failing when SMTP is not configured" do
    out, error = with_migration_context(MIGRATED) { run_task(doctor(env: {})) }

    assert_nil error, "warnings must not exit non-zero"
    assert_match(/^WARN  Mail +SMTP is not configured: invitations, password resets and away emails are not sent/, out)
    assert_match(/^0 failures, 1 warning\.$/, out)
  end

  test "fails and exits 1 when migrations are pending" do
    out, error = with_migration_context(PENDING) { run_task(doctor) }

    assert_equal 1, error&.status
    assert_match(/^FAIL  Migrations +2 pending migrations \(20261119140000, 20261119153000\): .*docker compose up -d runs bin\/rails db:prepare\), or run bin\/rails db:migrate, see UPGRADING\.md\.$/, out)
    assert_match(/^1 failure, 0 warnings\.$/, out)
  end

  test "counts pending migrations against the real database and lists the first three" do
    context = ActiveRecord::Base.connection_pool.migration_context
    assert_equal :ok, line(doctor, "Migrations").status, "the test database is migrated"

    newest = context.migrations.last(4)
    four = newest.map(&:version)
    context.stub(:get_all_versions, context.get_all_versions - four) do
      ActiveRecord::Base.connection_pool.stub(:migration_context, context) do
        migrations = line(doctor, "Migrations")
        assert_equal :fail, migrations.status
        assert_match(/\A4 pending migrations \(#{four.first(3).join(", ")}, \.\.\.\): /, migrations.message)
      end
    end
  end

  # The version check: GitHub's answer is stubbed at Net::HTTP.start.
  Response = Struct.new(:code, :body)

  def version_line(response: nil, error: nil, env: {})
    d = Parletto::Doctor.new(env: env)
    start = ->(*_args, **_options) { error ? raise(error) : response }
    Net::HTTP.stub(:start, start) { d.send(:check_version) }
  end

  def release(tag)
    Response.new("200", { tag_name: tag, name: tag }.to_json)
  end

  test "version: OK on the latest release, WARN when a newer one is out, never FAIL" do
    major, minor, patch = Gem::Version.new(Parletto::VERSION).segments
    # Compared as versions, not strings: 0.1.12 is newer than 0.1.2
    newer = "v#{major}.#{minor}.#{patch + 10}"
    Parletto.stub(:version, Parletto::VERSION) do
      Parletto.stub(:revision, "9f9baa1") do
        ok = version_line(response: release("v#{Parletto::VERSION}"))
        assert_equal :ok, ok.status
        assert_equal "This runs #{Parletto::VERSION} (9f9baa1), the latest release.", ok.message

        warn = version_line(response: release(newer))
        assert_equal :warn, warn.status
        assert_equal "This runs #{Parletto::VERSION} (9f9baa1); the latest release is #{newer}. Read its CHANGELOG entry and upgrade as in UPGRADING.md (back up first).", warn.message

        older = version_line(response: release("v0.0.0"))
        assert_equal :ok, older.status
        assert_equal "This runs #{Parletto::VERSION} (9f9baa1), newer than the latest release (v0.0.0).", older.message
      end
    end
  end

  test "version: a build of main after the latest release is OK" do
    Parletto.stub(:version, "#{Parletto::VERSION}+unreleased") do
      Parletto.stub(:revision, nil) do
        line = version_line(response: release("v#{Parletto::VERSION}"))
        assert_equal :ok, line.status
        assert_equal "This runs #{Parletto::VERSION}+unreleased: main after v#{Parletto::VERSION}, the latest release.", line.message
      end
    end
  end

  test "version: a private repository, a rate limit, a timeout or no network is a neutral could-not-check" do
    {
      Response.new("404", '{"message":"Not Found"}') => "GitHub answered HTTP 404",
      Response.new("403", '{"message":"API rate limit exceeded"}') => "GitHub answered HTTP 403",
      Response.new("200", "<html>captive portal</html>") => "JSON::ParserError",
      Response.new("200", '{"tag_name":"nightly"}') => 'unexpected release tag "nightly"'
    }.each do |response, reason|
      line = version_line(response: response)
      assert_equal :ok, line.status, reason
      assert_equal "Could not check for a newer release (#{reason}). See the releases page, https://github.com/Graffic-Applications/parletto-core/releases, or set PARLETTO_UPDATE_CHECK=0 to skip this.", line.message
    end

    [ Net::OpenTimeout.new, SocketError.new("getaddrinfo: nodename nor servname provided"), Errno::ECONNREFUSED.new, OpenSSL::SSL::SSLError.new ].each do |error|
      line = version_line(error: error)
      assert_equal :ok, line.status
      assert_match(/\ACould not check for a newer release \(#{Regexp.escape(error.class.name)}\)\./, line.message)
    end
  end

  test "version: without network the whole report still passes" do
    d = doctor
    d.singleton_class.remove_method(:latest_release_tag)
    Net::HTTP.stub(:start, ->(*, **) { raise SocketError, "no network" }) do
      out, error = with_migration_context(MIGRATED) { run_task(d) }
      assert_nil error
      assert_match(/^OK    Version +Could not check for a newer release \(SocketError\)\./, out)
    end
  end

  test "version: PARLETTO_UPDATE_CHECK=0 (or false) and PARLETTO_DOCTOR_OFFLINE=1 skip the request" do
    Net::HTTP.stub(:start, ->(*, **) { flunk "must not connect" }) do
      assert_equal "Not checked for a newer release (PARLETTO_UPDATE_CHECK=0).", Parletto::Doctor.new(env: { "PARLETTO_UPDATE_CHECK" => "0" }).send(:check_version).message
      assert_equal "Not checked for a newer release (PARLETTO_UPDATE_CHECK=false).", Parletto::Doctor.new(env: { "PARLETTO_UPDATE_CHECK" => "false" }).send(:check_version).message
      assert_equal "Not checked for a newer release (PARLETTO_UPDATE_CHECK=Off).", Parletto::Doctor.new(env: { "PARLETTO_UPDATE_CHECK" => "Off" }).send(:check_version).message
      assert_equal "Not checked for a newer release (PARLETTO_DOCTOR_OFFLINE=1).", Parletto::Doctor.new(env: { "PARLETTO_DOCTOR_OFFLINE" => "1" }).send(:check_version).message
    end
  end

  test "version: asks GitHub's latest release endpoint with a short timeout and no install data" do
    calls = []
    start = lambda do |host, port, **options, &block|
      calls << [ host, port, options ]
      http = Object.new
      http.define_singleton_method(:get) do |path, headers|
        calls << [ path, headers ]
        Response.new("200", { tag_name: "v#{Parletto::VERSION}" }.to_json)
      end
      block.call(http)
    end
    Net::HTTP.stub(:start, start) do
      assert_equal "v#{Parletto::VERSION}", Parletto::Doctor.new(env: {}).send(:latest_release_tag)
    end
    assert_equal [ "api.github.com", 443, { use_ssl: true, open_timeout: 3, read_timeout: 3, ssl_timeout: 3 } ], calls.first
    assert_equal [ "/repos/Graffic-Applications/parletto-core/releases/latest", { "Accept" => "application/vnd.github+json", "User-Agent" => "parletto-doctor" } ], calls.second
  end

  test "version: with a cache, asks GitHub once an hour and a failure again after 5 minutes" do
    cache = ActiveSupport::Cache::MemoryStore.new
    calls = 0
    answers = [ -> { raise Net::OpenTimeout }, -> { "v#{Parletto::VERSION}" } ]
    fresh = -> do
      Parletto::Doctor.new(env: {}, cache: cache).tap do |d|
        d.define_singleton_method(:fetch_latest_release_tag) { calls += 1; answers.first.call }
      end
    end

    assert_match(/Could not check for a newer release \(Net::OpenTimeout\)/, fresh.call.send(:check_version).message)
    assert_match(/Could not check/, fresh.call.send(:check_version).message)
    assert_equal 1, calls

    answers.shift
    travel 6.minutes do
      assert_match(/the latest release\.\z/, fresh.call.send(:check_version).message)
      assert_equal 2, calls
    end
    travel 50.minutes do
      fresh.call.send(:check_version)
      assert_equal 2, calls
    end
    travel 67.minutes do
      fresh.call.send(:check_version)
      assert_equal 3, calls
    end
  end

  test "version: without a cache, asks GitHub every time" do
    calls = 0
    2.times do
      d = Parletto::Doctor.new(env: {})
      d.define_singleton_method(:fetch_latest_release_tag) { calls += 1; "v#{Parletto::VERSION}" }
      d.send(:check_version)
    end
    assert_equal 2, calls
  end

  # A Compose install's doctor whose bin/backup marker is in a scratch directory
  # (and bin/restore's, restored_age ago from the backup +stamp+)
  def backup_doctor(marker_age:, restored_age: nil, stamp: "20261214-030000", env: SMTP_ENV.merge("PARLETTO_INSTALL" => "compose"), **options)
    dir = Dir.mktmpdir("doctor-backup")
    marker = File.join(dir, ".last-backup")
    if marker_age
      File.write(marker, "")
      File.utime(Time.now - marker_age, Time.now - marker_age, marker)
    end
    if restored_age
      File.write(File.join(dir, ".last-restore"), "#{stamp}\n")
      File.utime(Time.now - restored_age, Time.now - restored_age, File.join(dir, ".last-restore"))
    end
    doctor(env: env, **options).tap { |d| d.define_singleton_method(:backup_marker_path) { marker } }
  ensure
    @backup_dirs = [ *@backup_dirs, dir ]
  end

  teardown { Array(@backup_dirs).each { |dir| FileUtils.rm_rf(dir) } }

  test "last backup: OK within 2 days of bin/backup, WARN older or never, never FAIL" do
    ok = backup_doctor(marker_age: 5.hours).send(:check_backup)
    assert_equal :ok, ok.status
    assert_equal "Last backup", ok.name
    assert_match(/\AThe last backup with bin\/backup was 5 hours ago \(\d{4}-\d\d-\d\d \d\d:\d\d UTC\)\.\z/, ok.message)

    assert_match(/was 30 minutes ago/, backup_doctor(marker_age: 30.minutes).send(:check_backup).message)

    old = backup_doctor(marker_age: 3.days).send(:check_backup)
    assert_equal :warn, old.status
    assert_match(/\AThe last backup with bin\/backup was 3 days ago .*Run bin\/backup on the host, and nightly from cron, see README\.md#back-up-and-restore\.\z/, old.message)

    User.update_all(created_at: 3.days.ago)
    none = backup_doctor(marker_age: nil).send(:check_backup)
    assert_equal :warn, none.status
    assert_match(/\ANo backup made with bin\/backup is on record \(copies of bin\/backup older/, none.message)
  end

  test "last backup: on a fresh install, WARN no backup yet without blaming older bin/backup copies" do
    fresh = /\ANo backup yet on this server\. Run bin\/backup on the host, and nightly from cron, see README\.md#back-up-and-restore\.\z/

    # Setup's first user an hour ago
    User.update_all(created_at: 1.hour.ago)
    one_hour = backup_doctor(marker_age: nil).send(:check_backup)
    assert_equal :warn, one_hour.status
    assert_match fresh, one_hour.message

    # No users yet
    User.stub(:minimum, nil) do
      assert_match fresh, backup_doctor(marker_age: nil).send(:check_backup).message
    end

    # Before migrations: no users table
    User.stub(:minimum, ->(*) { raise ActiveRecord::StatementInvalid, "no such table: users" }) do
      none = backup_doctor(marker_age: nil).send(:check_backup)
      assert_equal :warn, none.status
      assert_match fresh, none.message
    end

    # An old install: the first user 3 days ago
    User.order(:id).first.update_columns(created_at: 3.days.ago)
    old = backup_doctor(marker_age: nil).send(:check_backup)
    assert_equal :warn, old.status
    assert_match(/\ANo backup made with bin\/backup is on record \(copies of bin\/backup older than this version don't record one\)\. Run bin\/backup/, old.message)

    # The doctor's clock decides: the same install 3 days on is no longer fresh
    User.update_all(created_at: 1.hour.ago)
    later = backup_doctor(marker_age: nil, now: 3.days.from_now).send(:check_backup)
    assert_match(/copies of bin\/backup older/, later.message)
  end

  test "last backup: after bin/restore with no backup since, WARN naming the restored backup, not old bin/backup copies" do
    restored = backup_doctor(marker_age: nil, restored_age: 2.hours).send(:check_backup)
    assert_equal :warn, restored.status
    assert_match(/\ARestored from the 20261214-030000 backup 2 hours ago \(\d{4}-\d\d-\d\d \d\d:\d\d UTC\); no backup made on this server since\. Run bin\/backup on the host, and nightly from cron, see README\.md#back-up-and-restore\.\z/, restored.message)
    assert_no_match(/older than this version/, restored.message)

    # Restoring onto a server that had backed up before: its old marker predates the restore
    assert_match(/\ARestored from the 20261214-030000 backup 2 hours ago/,
      backup_doctor(marker_age: 3.days, restored_age: 2.hours).send(:check_backup).message)

    # A record without a stamp still says it was a restore
    assert_match(/\ARestored from a backup 2 hours ago/,
      backup_doctor(marker_age: nil, restored_age: 2.hours, stamp: "").send(:check_backup).message)

    # A backup since the restore is the last backup again
    since = backup_doctor(marker_age: 1.hour, restored_age: 2.hours).send(:check_backup)
    assert_equal :ok, since.status
    assert_match(/\AThe last backup with bin\/backup was 1 hour ago/, since.message)
  end

  test "last backup: only checked on Docker Compose installs, which back up with bin/backup" do
    assert_nil backup_doctor(marker_age: nil, env: SMTP_ENV).send(:check_backup)
    assert_nil backup_doctor(marker_age: nil, env: SMTP_ENV.merge("KAMAL_CONTAINER_NAME" => "parletto-web")).send(:check_backup)

    doctor = backup_doctor(marker_age: 1.hour)
    out, error = with_migration_context(MIGRATED) { run_task(doctor) }
    assert_nil error
    assert_match(/^OK    Last backup +The last backup with bin\/backup was 1 hour ago/, out)
  end

  test "a check that raises is a FAIL line, and the other checks still run" do
    doctor = doctor()
    doctor.define_singleton_method(:check_mail) { raise "boom" }

    with_migration_context(MIGRATED) do
      assert_equal :fail, line(doctor, "Mail").status
      assert_equal "The check itself failed (RuntimeError: boom).", line(doctor, "Mail").message
      assert_equal :ok, line(doctor, "Jobs").status
    end
  end

  test "an unreachable PostgreSQL is a Database FAIL that says where and how to start it, without the password" do
    config = ActiveRecord::DatabaseConfigurations::HashConfig.new("production", "primary",
      { adapter: "postgresql", host: "db", port: 5432, database: "parletto_production", password: "s3cret-pw" })
    error = ActiveRecord::DatabaseConnectionError.new("There is an issue connecting with your hostname: db.\n\nPlease check your database configuration.")

    ActiveRecord::Base.stub(:connection, -> { raise error }) do
      ActiveRecord::Base.stub(:connection_db_config, config) do
        result = line(doctor, "Database")
        assert_equal :fail, result.status
        assert_match(/\ACould not connect to PostgreSQL at db:5432 \(There is an issue connecting with your hostname: db\.\)/, result.message)
        assert_match(/docker compose logs db/, result.message)
        assert_no_match(/s3cret-pw/, result.message)
      end
    end
  end

  test "host: fails in production when ACTION_MAILER_HOST is unset or local and SMTP sends emails" do
    with_default_url_options(host: "example.com") do
      result = line(doctor(production: true), "Host")
      assert_equal :fail, result.status
      assert_match "ACTION_MAILER_HOST is not set", result.message
    end

    with_default_url_options(host: "localhost", port: 3000) do
      result = line(doctor(env: SMTP_ENV.merge("ACTION_MAILER_HOST" => "localhost"), production: true), "Host")
      assert_equal :fail, result.status
      assert_match "only works on the server itself", result.message
    end

    with_default_url_options(host: "") do
      assert_equal :fail, line(doctor(production: true), "Host").status
    end

    with_default_url_options(host: "chat.example.com") do
      result = line(doctor(env: SMTP_ENV.merge("ACTION_MAILER_HOST" => "chat.example.com"), production: true), "Host")
      assert_equal :ok, result.status
      assert_match %r{start with https?://chat\.example\.com/}, result.message
    end
  end

  # A fresh Compose quick start has neither; in-app links use the request host
  test "host: only warns in production when ACTION_MAILER_HOST is unset or local and SMTP is not configured" do
    with_default_url_options(host: "example.com") do
      result = line(doctor(env: {}, production: true), "Host")
      assert_equal :warn, result.status
      assert_equal "ACTION_MAILER_HOST is not set; it only matters once you set up SMTP, because links in emails would point at example.com. " \
        "Set it to the address people use before enabling mail.", result.message
    end

    with_default_url_options(host: "localhost", port: 3000) do
      result = line(doctor(env: { "ACTION_MAILER_HOST" => "localhost" }, production: true), "Host")
      assert_equal :warn, result.status
      assert_match "only works on the server itself; it only matters once you set up SMTP", result.message
    end

    with_default_url_options(host: "chat.example.com") do
      result = line(doctor(env: { "ACTION_MAILER_HOST" => "chat.example.com" }, production: true), "Host")
      assert_equal :ok, result.status
      assert_match %r{\AInvitation and password-reset links start with https?://chat\.example\.com/\.\z}, result.message
    end
  end

  # A local trial capturing mail, such as the Compose quick start with Mailpit
  test "host: a local host with SMTP only warns when DISABLE_SSL=true, and the local trial exits 0" do
    env = SMTP_ENV.merge("ACTION_MAILER_HOST" => "localhost:3471", "DISABLE_SSL" => "true")
    with_default_url_options(host: "localhost", port: 3471) do
      result = line(doctor(env: env, production: true), "Host")
      assert_equal :warn, result.status
      assert_equal "Links in emails point at http://localhost:3471/, so mail links only work on this machine: " \
        "fine for a local trial (DISABLE_SSL=true) that captures mail, for example with Mailpit. " \
        "On a server, set ACTION_MAILER_HOST to the address people use.", result.message

      result = line(doctor(env: env.except("DISABLE_SSL"), production: true), "Host")
      assert_equal :fail, result.status
      assert_match "only works on the server itself", result.message

      out, error = with_migration_context(MIGRATED) { run_task(doctor(env: env, production: true)) }
      assert_nil error
      assert_match(/^WARN  Host +Links in emails point at http:\/\/localhost:3471\/, so mail links only work on this machine/, out)
      assert_no_match(/^FAIL/, out)
    end
  end

  test "a production install with no SMTP and no ACTION_MAILER_HOST warns twice and exits 0" do
    out, error = with_default_url_options(host: "example.com") do
      with_migration_context(MIGRATED) { run_task(doctor(env: {}, production: true)) }
    end

    assert_nil error
    assert_match(/^WARN  Host +ACTION_MAILER_HOST is not set; it only matters once you set up SMTP/, out)
    assert_match(/^WARN  Mail +SMTP is not configured/, out)
    assert_no_match(/^FAIL/, out)
    assert_match(/^0 failures, 2 warnings\.$/, out)
  end

  test "https: warns in production with DISABLE_SSL=true, OK with SSL enforced or outside production" do
    result = line(doctor(env: SMTP_ENV.merge("DISABLE_SSL" => "true"), production: true), "HTTPS")
    assert_equal :warn, result.status
    assert_equal "HTTPS is not enforced (DISABLE_SSL=true): secure cookies and HSTS are off. " \
      "Browsers allow notifications when Parletto is closed only on https:// or http://localhost. " \
      "Fine on http://localhost; on a server, serve HTTPS and remove DISABLE_SSL (see DEPLOYMENT.md#tls).", result.message

    result = line(doctor(production: true), "HTTPS")
    assert_equal :ok, result.status
    assert_equal "HTTPS is enforced, with secure cookies and HSTS.", result.message

    assert_equal :ok, line(doctor(env: SMTP_ENV.merge("DISABLE_SSL" => "true")), "HTTPS").status
  end

  def with_credentials(credentials, &block)
    WebPushKeys.reset!
    Rails.application.credentials.stub(:dig, ->(*keys) { credentials.dig(*keys) }, &block)
  ensure
    WebPushKeys.reset!
  end

  def vapid_credentials
    pair = OpenSSL::PKey::EC.generate("prime256v1")
    { web_push: { vapid_public_key: Base64.urlsafe_encode64(pair.public_key.to_octet_string(:uncompressed), padding: false),
                  vapid_private_key: Base64.urlsafe_encode64(pair.private_key.to_s(2), padding: false) } }
  end

  test "push: names where the Web Push key comes from" do
    with_credentials(vapid_credentials) do
      result = line(doctor, "Push")
      assert_equal :ok, result.status
      assert_equal "Web Push key from the web_push credentials.", result.message
    end

    with_credentials({}) do
      result = line(doctor, "Push")
      assert_equal :ok, result.status
      assert_equal "Web Push key derived from secret_key_base (changing it makes everyone opt in again).", result.message
    end
  end

  test "push: a web_push credentials value that is not a valid key fails and exits 1" do
    mismatched = vapid_credentials.deep_merge(web_push: { vapid_public_key: vapid_credentials.dig(:web_push, :vapid_public_key) })

    with_credentials(mismatched) do
      result = line(doctor, "Push")
      assert_equal :fail, result.status
      assert_equal "The Web Push key could not be built (ArgumentError): fix the web_push credentials or remove them to derive the key.", result.message
    end

    with_credentials(web_push: { vapid_private_key: "not a key!" }) do
      out, error = with_migration_context(MIGRATED) { run_task(doctor) }
      assert_equal 1, error&.status
      assert_match(/^FAIL  Push +The Web Push key could not be built \(ArgumentError\)/, out)
    end
  end

  # Socket.tcp is stubbed: the tests never connect to the network.
  def push_line(doctor)
    doctor.results.select { |r| r.name == "Push" }.last
  end

  # A healthy production doctor whose Socket.tcp raises the given error for these hosts
  def with_push_services(failing: {})
    connected = []
    tcp = lambda do |host, port, connect_timeout:, resolv_timeout:, &block|
      assert_equal 443, port
      assert_equal 3, connect_timeout
      raise failing[host] if failing.key?(host)
      connected << host
      block.call
    end
    production = doctor(env: SMTP_ENV.merge("ACTION_MAILER_HOST" => "chat.example.com"), production: true, push_services: false)
    with_default_url_options(host: "chat.example.com") do
      with_migration_context(MIGRATED) do
        Socket.stub(:tcp, tcp) { yield production, connected }
      end
    end
  end

  test "push: OK when every push service accepts a connection on port 443" do
    with_push_services do |doctor, connected|
      result = push_line(doctor)
      assert_equal :ok, result.status
      assert_equal "Push services reachable (Google, Mozilla, Apple).", result.message
      assert_equal %w[fcm.googleapis.com updates.push.services.mozilla.com web.push.apple.com], connected

      out, error = run_task(doctor)
      assert_nil error
      assert_match(/^OK    Push +Push services reachable \(Google, Mozilla, Apple\)\.$/, out)
      assert_match(/^All checks passed\.$/, out)
    end
  end

  test "push: warns naming only the push service that could not be reached, and exits 0" do
    with_push_services(failing: { "updates.push.services.mozilla.com" => Errno::ECONNREFUSED }) do |doctor|
      result = push_line(doctor)
      assert_equal :warn, result.status
      assert_equal "Could not connect to updates.push.services.mozilla.com (Mozilla) on port 443: devices on Firefox get no notifications when Parletto is closed. " \
        "Allow outbound HTTPS to it through the firewall or proxy, see docs/self-hosting.md#notifications-when-parletto-is-closed.", result.message

      out, error = run_task(doctor)
      assert_nil error, "an unreachable push service must not exit non-zero"
      assert_match(/^0 failures, 1 warning\.$/, out)
      assert_match(/^WARN  Push +Could not connect to updates\.push\.services\.mozilla\.com \(Mozilla\)/, out)
    end
  end

  test "push: a timeout or a failed DNS lookup counts as unreachable" do
    failing = { "fcm.googleapis.com" => IO::TimeoutError, "web.push.apple.com" => Socket::ResolutionError }
    with_push_services(failing: failing) do |doctor|
      result = push_line(doctor)
      assert_equal :warn, result.status
      assert_match "Could not connect to fcm.googleapis.com (Google) and web.push.apple.com (Apple) on port 443: devices on Chrome or Safari", result.message
      assert_match "Allow outbound HTTPS to them", result.message
    end
  end

  test "push: push services not checked with PARLETTO_DOCTOR_OFFLINE=1, outside production or with DISABLE_SSL=true" do
    Socket.stub(:tcp, ->(*) { flunk "must not connect" }) do
      {
        doctor(env: SMTP_ENV.merge("PARLETTO_DOCTOR_OFFLINE" => "1"), production: true, push_services: false) => "Push services not checked (PARLETTO_DOCTOR_OFFLINE=1).",
        doctor(env: SMTP_ENV, push_services: false) => "Push services not checked outside production.",
        doctor(env: SMTP_ENV.merge("DISABLE_SSL" => "true"), production: true, push_services: false) => "Push services not checked with DISABLE_SSL=true."
      }.each do |doctor, message|
        result = push_line(doctor)
        assert_equal :ok, result.status
        assert_equal message, result.message
      end

      offline = doctor(env: SMTP_ENV.merge("PARLETTO_DOCTOR_OFFLINE" => "1"), production: true)
      out, error = with_default_url_options(host: "chat.example.com") { with_migration_context(MIGRATED) { run_task(offline) } }
      assert_nil error
      assert_match(/^OK    Push +Push services not checked \(PARLETTO_DOCTOR_OFFLINE=1\)\.$/, out)
    end
  end

  test "a Compose quick start (no SMTP, no ACTION_MAILER_HOST, DISABLE_SSL=true) warns three times and exits 0" do
    out, error = with_default_url_options(host: "example.com") do
      with_migration_context(MIGRATED) { run_task(doctor(env: { "DISABLE_SSL" => "true" }, production: true)) }
    end

    assert_nil error
    assert_match(/^WARN  HTTPS +HTTPS is not enforced \(DISABLE_SSL=true\)/, out)
    assert_match(/^OK    Push +Web Push key /, out)
    assert_no_match(/^FAIL/, out)
    assert_match(/^0 failures, 3 warnings\.$/, out)
  end

  test "host: localhost is fine outside production" do
    with_default_url_options(host: "localhost", port: 3000) do
      assert_equal :ok, line(doctor, "Host").status
    end
  end

  test "mail: warns about a user name without a password and the default sender" do
    result = line(doctor(env: SMTP_ENV.except("SMTP_PASSWORD")), "Mail")
    assert_equal :warn, result.status
    assert_match "no password", result.message

    result = line(doctor(env: SMTP_ENV.except("SMTP_FROM")), "Mail")
    assert_equal :warn, result.status
    assert_match "set SMTP_FROM", result.message
  end

  test "storage: an upload root that cannot be created fails, low disk space warns" do
    service = ActiveStorage::Blob.service
    service.stub(:root, "/nonexistent-parletto-doctor/storage") do
      assert_equal :fail, line(doctor, "Uploads").status
    end

    low = doctor
    low.define_singleton_method(:free_bytes) { |_path| 200.megabytes }
    result = line(low, "Disk space")
    assert_equal :warn, result.status
    assert_match "Only 200 MB free", result.message
  end

  test "database: integrity_check problems fail" do
    connection = ActiveRecord::Base.connection
    with_migration_context(MIGRATED) do
      connection.stub(:adapter_name, "SQLite") do
        connection.stub(:select_values, [ "*** in database main ***" ]) do
          result = line(doctor, "Integrity")
          assert_equal :fail, result.status
          assert_match "bin/restore", result.message
        end
      end
    end
  end

  test "database: no integrity check on adapters other than SQLite" do
    connection = ActiveRecord::Base.connection
    with_migration_context(MIGRATED) do
      connection.stub(:adapter_name, "PostgreSQL") do
        assert_nil line(doctor, "Integrity")
        assert_equal :ok, line(doctor, "Migrations").status
      end
    end
  end

  # A doctor that sees Solid Queue with these processes and last runs.
  def jobs_doctor(processes:, runs: {}, schedule_path:, now:)
    doctor(env: SMTP_ENV.merge("SOLID_QUEUE_RECURRING_SCHEDULE" => schedule_path), now: now).tap do |doctor|
      doctor.define_singleton_method(:solid_queue?) { true }
      doctor.define_singleton_method(:queue_processes) { processes }
      doctor.define_singleton_method(:last_recurring_runs) { runs }
    end
  end

  RECURRING = <<~YAML.freeze
    test:
      every_minute:
        class: DeliverMessageRemindersJob
        schedule: every minute
      nightly:
        class: CleanupExpiredSessionsJob
        schedule: at 3am every day
  YAML

  test "jobs: OK when a worker and the scheduler are alive and every recurring task ran since it was due" do
    now = Time.utc(2026, 11, 3, 12, 0, 30)
    processes = [
      QueueProcess.new(kind: "Worker", last_heartbeat_at: now - 30.seconds, created_at: now - 2.days),
      QueueProcess.new(kind: "Scheduler", last_heartbeat_at: now - 30.seconds, created_at: now - 2.days)
    ]
    runs = { "every_minute" => Time.utc(2026, 11, 3, 12, 0), "nightly" => Time.utc(2026, 11, 3, 3, 0) }

    with_recurring_schedule(RECURRING) do |path|
      result = line(jobs_doctor(processes: processes, runs: runs, schedule_path: path, now: now), "Jobs")
      assert_equal :ok, result.status
      assert_equal "2 Solid Queue processes running; 2 recurring tasks on schedule.", result.message
    end
  end

  test "jobs: FAIL when no worker has a heartbeat in the last 5 minutes" do
    now = Time.current
    processes = [ QueueProcess.new(kind: "Worker", last_heartbeat_at: now - 6.minutes, created_at: now - 1.day) ]

    with_recurring_schedule(RECURRING) do |path|
      result = line(jobs_doctor(processes: processes, schedule_path: path, now: now), "Jobs")
      assert_equal :fail, result.status
      assert_match "background jobs are not running", result.message
      assert_match "SOLID_QUEUE_IN_PUMA=true", result.message
    end
  end

  test "jobs: FAIL when a recurring task missed its due time, or no scheduler runs" do
    now = Time.utc(2026, 11, 3, 12, 0, 30)
    worker = QueueProcess.new(kind: "Worker", last_heartbeat_at: now - 10.seconds, created_at: now - 2.days)
    scheduler = QueueProcess.new(kind: "Scheduler", last_heartbeat_at: now - 10.seconds, created_at: now - 2.days)
    runs = { "every_minute" => Time.utc(2026, 11, 3, 11, 50), "nightly" => Time.utc(2026, 11, 3, 3, 0) }

    with_recurring_schedule(RECURRING) do |path|
      result = line(jobs_doctor(processes: [ worker, scheduler ], runs: runs, schedule_path: path, now: now), "Jobs")
      assert_equal :fail, result.status
      assert_equal "Recurring jobs not running: reminders, send-later and cleanup will not fire (late: every_minute). " \
        "Set SOLID_QUEUE_IN_PUMA=true or start a bin/jobs container, see DEPLOYMENT.md#background-jobs-required.", result.message

      result = line(jobs_doctor(processes: [ worker ], runs: runs, schedule_path: path, now: now), "Jobs")
      assert_equal :fail, result.status
      assert_match "late: every_minute, nightly", result.message
    end
  end

  test "jobs: a scheduler that just started is not late for tasks it never ran" do
    now = Time.utc(2026, 11, 3, 12, 0, 30)
    processes = [
      QueueProcess.new(kind: "Worker", last_heartbeat_at: now - 5.seconds, created_at: now - 20.seconds),
      QueueProcess.new(kind: "Scheduler", last_heartbeat_at: now - 5.seconds, created_at: now - 20.seconds)
    ]

    with_recurring_schedule(RECURRING) do |path|
      assert_equal :ok, line(jobs_doctor(processes: processes, schedule_path: path, now: now), "Jobs").status
    end
  end

  test "jobs: not checked when Active Job does not use Solid Queue" do
    result = line(doctor, "Jobs")
    assert_equal :ok, result.status
    assert_match "Not checked", result.message
  end

  test "the recurring schedules read from config/recurring.yml in production match Solid Queue's" do
    config = YAML.load(ERB.new(Rails.root.join("config/recurring.yml").read).result, aliases: true)
    expected = config["production"].select { |_key, options| options["schedule"] }.keys

    Rails.stub(:env, ActiveSupport::EnvironmentInquirer.new("production")) do
      schedules = doctor.send(:recurring_schedules)
      assert_equal expected, schedules.map(&:key)
      # Every entry parses; a daily task is next due within a day
      schedules.each { |task| assert_operator task.next_time_after(Time.current), :<=, 1.day.from_now }
    end
  end

  # Runs parletto:key_check. Returns [stdout, SystemExit or nil].
  def run_key_check
    error = nil
    out, = capture_io do
      Rake::Task["parletto:key_check"].reenable
      Rake::Task["parletto:key_check"].invoke
    rescue SystemExit => e
      error = e
    end
    [ out, error ]
  end

  # What another install's SECRET_KEY_BASE would have written
  def other_key_provider
    ActiveRecord::Encryption::DerivedSecretKeyProvider.new(SecureRandom.hex(32))
  end

  def other_verifier
    ActiveSupport::MessageVerifier.new(SecureRandom.hex(64), digest: "SHA256", serializer: JSON)
  end

  def message_with_attachment(sgid)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("file"), filename: "notes.txt", content_type: "text/plain")
    sgid ||= blob.attachable_sgid
    mention = %(<action-text-attachment content-type="text/x-mention" content="@One"></action-text-attachment>)
    Message.create!(user: users(:one), channel: channels(:one),
      content: %(<div>file</div><action-text-attachment sgid="#{sgid}"></action-text-attachment>#{mention}))
    blob
  end

  test "secret key: nothing encrypted or signed yet is OK, and key_check exits 0" do
    assert_not User.where.not(otp_secret: nil).exists?
    # Mentions are matched by their content, so their sgid is not checked
    foreign = SignedGlobalID.create(users(:one), verifier: other_verifier).to_s
    rich_text = Message.create!(user: users(:one), channel: channels(:one), content: "<div>hi</div>").content
    rich_text.update_column(:body, %(<div>hi <action-text-attachment content-type="text/x-mention" sgid="#{foreign}"></action-text-attachment></div>))

    secret_key = line(doctor, "Secret key")
    assert_equal :ok, secret_key.status
    assert_equal "Nothing encrypted or signed yet to check SECRET_KEY_BASE against.", secret_key.message

    out, error = run_key_check
    assert_nil error
    assert_equal "OK    Secret key  Nothing encrypted or signed yet to check SECRET_KEY_BASE against.\n", out
  end

  test "secret key: OK when a two-factor secret decrypts and an attachment's signed id verifies" do
    users(:one).update!(otp_secret: ROTP::Base32.random)
    blob = message_with_attachment(nil)
    # A file deleted since is still signed with this key
    blob.delete

    secret_key = line(doctor, "Secret key")
    assert_equal :ok, secret_key.status
    assert_equal "The data matches SECRET_KEY_BASE: a two-factor secret decrypts and a message attachment's signed id verifies.", secret_key.message
    _, error = run_key_check
    assert_nil error
  end

  test "secret key: a two-factor secret from another key FAILs, in the doctor and key_check" do
    ActiveRecord::Encryption.with_encryption_context(key_provider: other_key_provider) do
      users(:one).update!(otp_secret: ROTP::Base32.random)
    end

    out, error = with_migration_context(MIGRATED) { run_task(doctor) }
    assert_equal 1, error&.status
    assert_match(/^FAIL  Secret key +A two-factor secret does not decrypt: this database was written under a different SECRET_KEY_BASE; put the old one back in \.env before anyone signs in or edits\.$/, out)

    out, error = run_key_check
    assert_equal 1, error&.status
    assert_match(/\AFAIL  Secret key  A two-factor secret does not decrypt: #{Regexp.escape(Parletto::Doctor::SECRET_KEY_MISMATCH)}\.\n\z/, out)
  end

  test "secret key: an attachment signed with another key FAILs, mentions are skipped" do
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("file"), filename: "notes.txt", content_type: "text/plain")
    foreign = SignedGlobalID.create(blob, for: ActionText::Attachable::LOCATOR_NAME, verifier: other_verifier).to_s
    message_with_attachment(foreign)
    # A file posted after the key change is signed with the new key and must not hide it
    message_with_attachment(nil)

    secret_key = line(doctor, "Secret key")
    assert_equal :fail, secret_key.status
    assert_equal "A message attachment's signed id does not verify: #{Parletto::Doctor::SECRET_KEY_MISMATCH}.", secret_key.message
    _, error = run_key_check
    assert_equal 1, error&.status
  end

  test "secret key: a check that raises is a FAIL from key_check too" do
    doctor = doctor()
    doctor.define_singleton_method(:stored_attachment_sgid) { raise ActiveRecord::StatementInvalid, "no such table" }
    Parletto::Doctor.stub(:new, doctor) do
      out, error = run_key_check
      assert_equal 1, error&.status
      assert_match(/\AFAIL  Secret key  The check itself failed \(ActiveRecord::StatementInvalid: no such table\)\./, out)
    end
  end

  PREVIOUS_ENV = SMTP_ENV.merge("SECRET_KEY_BASE_PREVIOUS" => "old-secret-key-base").freeze

  test "credentials: says when SECRET_KEY_BASE_PREVIOUS is set" do
    assert_no_match(/PREVIOUS/, line(doctor, "Credentials").message)

    credentials = line(doctor(env: PREVIOUS_ENV), "Credentials")
    assert_equal :ok, credentials.status
    assert_match(/; SECRET_KEY_BASE_PREVIOUS is set, so what was signed or encrypted under the old key still reads \(see Secret key\)\.\z/, credentials.message)
  end

  # What config/initializers/secret_key_base_previous.rb and
  # active_record_encryption.rb set up at boot with SECRET_KEY_BASE_PREVIOUS
  # (test/integration/secret_key_base_previous_test.rb boots them for real)
  def with_previous_key_fallback(old_secret, old_key_provider)
    verifier = SignedGlobalID.verifier
    SignedGlobalID.verifier = GlobalID::Verifier.new(Rails.application.key_generator.generate_key("signed_global_ids"))
      .rotate(old_secret)
    ActiveRecord::Encryption.with_encryption_context(key_provider: old_key_provider) { yield }
  ensure
    SignedGlobalID.verifier = verifier
  end

  test "secret key: data that only reads under SECRET_KEY_BASE_PREVIOUS WARNs, and key_check exits 0" do
    old_verifier = GlobalID::Verifier.new(old_secret = SecureRandom.hex(64))
    old_key_provider = other_key_provider
    ActiveRecord::Encryption.with_encryption_context(key_provider: old_key_provider) do
      users(:one).update!(otp_secret: ROTP::Base32.random)
    end
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("file"), filename: "notes.txt", content_type: "text/plain")
    message_with_attachment(SignedGlobalID.create(blob, for: ActionText::Attachable::LOCATOR_NAME, verifier: old_verifier).to_s)

    with_previous_key_fallback(old_secret, old_key_provider) do
      secret_key = line(doctor(env: PREVIOUS_ENV), "Secret key")
      assert_equal :warn, secret_key.status
      assert_equal "A two-factor secret and a message attachment's signed id only read under SECRET_KEY_BASE_PREVIOUS: " \
        "when convenient, re-sign and re-encrypt what the old key wrote (DEPLOYMENT.md#change-secret_key_base), then remove SECRET_KEY_BASE_PREVIOUS.", secret_key.message

      out, error = run_key_check
      assert_nil error
      assert_match(/\AWARN  Secret key  A two-factor secret and a message attachment's signed id only read under SECRET_KEY_BASE_PREVIOUS: /, out)
    end

    # Without the fallback, as today
    assert_equal :fail, line(doctor, "Secret key").status
  end

  test "secret key: one sample under SECRET_KEY_BASE_PREVIOUS is named alone" do
    old_verifier = GlobalID::Verifier.new(old_secret = SecureRandom.hex(64))
    users(:one).update!(otp_secret: ROTP::Base32.random)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("file"), filename: "notes.txt", content_type: "text/plain")
    message_with_attachment(SignedGlobalID.create(blob, for: ActionText::Attachable::LOCATOR_NAME, verifier: old_verifier).to_s)

    with_previous_key_fallback(old_secret, ActiveRecord::Encryption.key_provider) do
      secret_key = line(doctor(env: PREVIOUS_ENV), "Secret key")
      assert_equal :warn, secret_key.status
      assert_match(/\AA message attachment's signed id only reads under SECRET_KEY_BASE_PREVIOUS: /, secret_key.message)
    end
  end

  test "secret key: with SECRET_KEY_BASE_PREVIOUS set and everything under the current key, says it can be removed" do
    users(:one).update!(otp_secret: ROTP::Base32.random)
    message_with_attachment(nil)

    secret_key = line(doctor(env: PREVIOUS_ENV), "Secret key")
    assert_equal :ok, secret_key.status
    assert_equal "The data matches SECRET_KEY_BASE: a two-factor secret decrypts and a message attachment's signed id verifies, " \
      "under the current key alone, so SECRET_KEY_BASE_PREVIOUS can be removed.", secret_key.message
  end
end
