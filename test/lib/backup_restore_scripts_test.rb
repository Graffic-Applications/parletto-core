require "test_helper"
require "open3"
require "tmpdir"

# Runs bin/backup and bin/restore against a scratch directory. A fake `docker`
# first on PATH stands in for `docker compose`: it maps /rails/storage and the
# container's /tmp to scratch directories and runs exec/run/cp on the host, so
# the real sqlite3 and tar do the work. bin/compose-smoke runs them for real.
class BackupRestoreScriptsTest < ActiveSupport::TestCase
  SHIM = <<~'BASH'.freeze
    #!/usr/bin/env bash
    set -euo pipefail
    echo "$*" >> "$FAKE_ROOT/log"
    [ "$1" = compose ] || { echo "fake docker: only compose" >&2; exit 1; }
    shift
    if [ -n "${FAKE_FAIL:-}" ] && [[ "$*" == *"$FAKE_FAIL"* ]]; then
      echo "fake docker: failing on purpose" >&2; exit 1
    fi
    # FAKE_ROOT is set aside first: on Linux it is under /tmp/ itself, and host
    # paths in it (BACKUP_DIR) must not be mapped.
    map() {
      local a="${1#web:}"
      a="${a//"$FAKE_ROOT"/@FAKE_ROOT@}"
      a="${a//\/rails\/storage/@FAKE_ROOT@/storage}"
      a="${a//\/tmp\//@FAKE_ROOT@/container_tmp/}"
      printf '%s' "${a//@FAKE_ROOT@/$FAKE_ROOT}"
    }
    command="$1"; shift
    case "$command" in
      ps)
        if [ "${*: -1}" = db ] && [ -n "${FAKE_DB_STOPPED:-}" ]; then exit 0; fi
        [ "$(cat "$FAKE_ROOT/state")" = running ] && echo fakecontainerid || true ;;
      stop) echo stopped > "$FAKE_ROOT/state" ;;
      up)
        if [ "$1" = -d ]; then echo running > "$FAKE_ROOT/state"; fi ;;
      exec|run)
        entrypoint=""
        while [ "$1" != web ] && [ "$1" != db ]; do
          [ "$1" = --entrypoint ] && entrypoint="$2"
          shift
        done
        service="$1"; shift
        [ -z "$entrypoint" ] || set -- "$entrypoint" "$@"
        # The web service's DATABASE_URL comes from FAKE_DATABASE_URL, never from
        # the environment the tests run in (bin/ci-pg sets one).
        if [ "$1" = printenv ]; then
          [ -n "${FAKE_DATABASE_URL:-}" ] || exit 1
          echo "$FAKE_DATABASE_URL"; exit 0
        fi
        # The db service: PostgreSQL's contents are the text in $FAKE_ROOT/pg.
        if [ "$service" = db ]; then
          case "$1" in
            pg_dump) printf 'PGDMP %s' "$(cat "$FAKE_ROOT/pg")" ;;
            pg_restore) cut -c 7- > "$FAKE_ROOT/pg" ;;
            psql) : > "$FAKE_ROOT/pg" ;;
          esac
          exit 0
        fi
        [ "$1" = chown ] && exit 0
        # parletto:key_check answers FAKE_KEY_CHECK: ok (default), mismatch or missing
        if [ "$1" = bin/rails ]; then
          case "${FAKE_KEY_CHECK:-ok}" in
            ok) echo "OK    Secret key  The data matches SECRET_KEY_BASE: a two-factor secret decrypts." ;;
            mismatch) echo "FAIL  Secret key  A two-factor secret does not decrypt: this database was written under a different SECRET_KEY_BASE; put the old one back in .env before anyone signs in or edits."; exit 1 ;;
            missing) echo "Don't know how to build task 'parletto:key_check'" >&2; exit 1 ;;
          esac
          exit 0
        fi
        args=()
        for a in "$@"; do args+=("$(map "$a")"); done
        exec "${args[@]}" ;;
      cp) cp -R "$(map "$1")" "$(map "$2")" ;;
      *) echo "fake docker: unknown compose $command" >&2; exit 1 ;;
    esac
  BASH

  PG_URL = "postgres://parletto:secret@db:5432/parletto_production".freeze

  setup do
    skip "sqlite3 not installed" unless system("command -v sqlite3 >/dev/null")
    @root = Dir.mktmpdir("parletto-backup-test")
    FileUtils.mkdir_p([ "#{@root}/bin", "#{@root}/storage/ab/cd", "#{@root}/container_tmp" ])
    File.write("#{@root}/bin/docker", SHIM)
    File.chmod(0o755, "#{@root}/bin/docker")
    File.write("#{@root}/state", "running")
    File.write("#{@root}/storage/ab/cd/abcd1234", "uploaded file")
    sqlite("#{@root}/storage/production.sqlite3", "pragma journal_mode=wal; create table messages(body); insert into messages values ('hello');")
    sqlite("#{@root}/storage/production_queue.sqlite3", "create table jobs(id);")
    @backups = "#{@root}/backups"
  end

  teardown { FileUtils.rm_rf(@root) if @root }

  test "scripts are shellcheck clean" do
    skip "shellcheck not installed" unless system("command -v shellcheck >/dev/null")
    output, status = Open3.capture2e("shellcheck", "bin/backup", "bin/restore", "bin/compose-smoke", "bin/ci-pg", chdir: Rails.root.to_s)
    assert status.success?, output
  end

  test "backup copies each database consistently and the uploads into a timestamped directory" do
    output, status = run_script("bin/backup")
    assert status.success?, output

    dest = only_backup
    assert_match(/\A\d{8}-\d{6}\z/, File.basename(dest))
    assert_match(/Backup written to #{Regexp.escape(dest)} \(\S+\)/, output)
    assert_equal %w[ab production.sqlite3 production_queue.sqlite3], Dir.children(dest).sort
    assert_equal "ok", sqlite("#{dest}/production.sqlite3", "pragma integrity_check;")
    assert_equal "hello", sqlite("#{dest}/production.sqlite3", "select body from messages;")
    assert_equal "uploaded file", File.read("#{dest}/ab/cd/abcd1234")
    assert_empty Dir.children("#{@root}/container_tmp"), "temp files left in the container"
  end

  test "backup records its time in the volume for the doctor, and leaves the marker out of the backup" do
    File.write("#{@root}/storage/.last-backup", "")
    File.utime(Time.now - 3.days, Time.now - 3.days, "#{@root}/storage/.last-backup")

    output, status = run_script("bin/backup")
    assert status.success?, output

    assert_in_delta Time.now, File.mtime("#{@root}/storage/.last-backup"), 60
    assert_not File.exist?("#{only_backup}/.last-backup"), "the marker was backed up"
  end

  test "restore records which backup it restored, before the app starts, and backups leave that record out" do
    _, status = run_script("bin/backup", "--archive")
    assert status.success?
    archive = only_backup

    output, status = run_script("bin/restore", "--yes", archive)
    assert status.success?, output
    record = "#{@root}/storage/.last-restore"
    assert_equal "#{File.basename(archive, ".tar.gz")}\n", File.read(record)
    assert_in_delta Time.now, File.mtime(record), 60
    log = File.read("#{@root}/log")
    assert_operator log.index(".last-restore"), :<, log.index("parletto:key_check")

    FileUtils.rm_rf(@backups)
    _, status = run_script("bin/backup")
    assert status.success?
    assert_not File.exist?("#{only_backup}/.last-restore"), "the restore record was backed up"
  end

  test "a failed backup records no backup time" do
    output, status = run_script("bin/backup", env: { "FAKE_FAIL" => "tar -C" })
    assert_not status.success?, output
    assert_not File.exist?("#{@root}/storage/.last-backup")
  end

  test "an upload landing while the files are copied doesn't fail the backup" do
    fake_tar(status: 1) # GNU tar's "file changed as we read it"
    output, status = run_script("bin/backup")
    assert status.success?, output
    assert_equal "uploaded file", File.read("#{only_backup}/ab/cd/abcd1234")
  end

  test "any other tar failure in the container fails the backup" do
    fake_tar(status: 2)
    output, status = run_script("bin/backup")
    assert_not status.success?, output
    assert_match "backup: failed, nothing was kept", output
    assert_empty Dir.children(@backups)
  end

  test "backup --archive writes one timestamped tar.gz that unpacks to a plain backup" do
    output, status = run_script("bin/backup", "--archive")
    assert status.success?, output

    archive = only_backup
    assert_match(/\A\d{8}-\d{6}\.tar\.gz\z/, File.basename(archive))
    assert File.file?(archive)
    assert_match(/Backup written to #{Regexp.escape(archive)} \(\S+\)/, output)

    unpacked = "#{@root}/unpacked"
    FileUtils.mkdir_p(unpacked)
    _, status = Open3.capture2e("tar", "-C", unpacked, "-xzf", archive)
    assert status.success?
    stamp = File.basename(archive, ".tar.gz")
    assert_equal [ stamp ], Dir.children(unpacked)
    assert_equal %w[ab production.sqlite3 production_queue.sqlite3], Dir.children("#{unpacked}/#{stamp}").sort
    assert_equal "hello", sqlite("#{unpacked}/#{stamp}/production.sqlite3", "select body from messages;")
    assert_equal "uploaded file", File.read("#{unpacked}/#{stamp}/ab/cd/abcd1234")
  end

  test "a failed backup --archive keeps nothing" do
    output, status = run_script("bin/backup", "--archive", env: { "FAKE_FAIL" => "tar -C" })
    assert_not status.success?, output
    assert_empty Dir.children(@backups)
  end

  test "--keep counts archives and directories together" do
    FileUtils.mkdir_p("#{@backups}/20250101-000000")
    File.write("#{@backups}/20250102-000000.tar.gz", "")
    File.write("#{@backups}/notes.tar.gz", "")
    output, status = run_script("bin/backup", "--archive", "--keep", "2")
    assert status.success?, output

    kept = Dir.children(@backups).sort
    assert_equal 3, kept.size, kept.inspect
    assert_includes kept, "20250102-000000.tar.gz"
    assert_includes kept, "notes.tar.gz"
    assert_not_includes kept, "20250101-000000"
  end

  test "backup refuses when the app is not running" do
    File.write("#{@root}/state", "stopped")
    output, status = run_script("bin/backup")
    assert_not status.success?
    assert_match(/web service is not running/, output)
    assert_not File.exist?(@backups)
  end

  test "a failed backup exits non-zero and keeps nothing" do
    output, status = run_script("bin/backup", env: { "FAKE_FAIL" => "production_queue.sqlite3 .backup" })
    assert_not status.success?, output
    assert_match(/failed, nothing was kept/, output)
    assert_empty Dir.children(@backups)
    assert_empty Dir.children("#{@root}/container_tmp")
  end

  test "--keep N removes all but the newest N backups and leaves other directories alone" do
    %w[20250101-000000 20250102-000000 20250103-000000 storage-20240101-000000].each { |d| FileUtils.mkdir_p("#{@backups}/#{d}") }
    output, status = run_script("bin/backup", "--keep", "2")
    assert status.success?, output

    kept = Dir.children(@backups).sort
    assert_equal 3, kept.size
    assert_includes kept, "20250103-000000"
    assert_includes kept, "storage-20240101-000000"
    assert_match(/Removing old backup .*20250101-000000/, output)
  end

  test "--keep rejects anything but a positive number" do
    _, status = run_script("bin/backup", "--keep", "0")
    assert_not status.success?
    assert_not File.exist?(@backups)
  end

  test "restore puts the backup's databases and uploads back and starts the app" do
    _, status = run_script("bin/backup")
    assert status.success?
    dest = only_backup

    sqlite("#{@root}/storage/production.sqlite3", "insert into messages values ('after the backup');")
    File.delete("#{@root}/storage/ab/cd/abcd1234")
    File.write("#{@root}/storage/production_cache.sqlite3", "stale")

    output, status = run_script("bin/restore", "--yes", dest)
    assert status.success?, output
    assert_equal "hello", sqlite("#{@root}/storage/production.sqlite3", "select group_concat(body) from messages;")
    assert_equal "uploaded file", File.read("#{@root}/storage/ab/cd/abcd1234")
    assert_not File.exist?("#{@root}/storage/production_cache.sqlite3")
    assert_equal "running", File.read("#{@root}/state").strip
    log = File.read("#{@root}/log")
    assert_match(/^compose stop web$/, log)
    assert_match(/^compose run --rm --no-deps --user root web chown -R rails:rails \/rails\/storage$/, log)
    assert_match(/^compose up -d --wait web$/, log)
    assert_match(/^compose run --rm --no-deps -T web bin\/rails parletto:key_check$/, log)
    assert_match(/^OK    Secret key /, output)
  end

  test "restore under a different SECRET_KEY_BASE keeps the files in place, leaves the app stopped and exits 1" do
    _, status = run_script("bin/backup")
    assert status.success?
    dest = only_backup
    sqlite("#{@root}/storage/production.sqlite3", "insert into messages values ('after the backup');")

    [ [], [ "--no-start" ] ].each do |flags|
      output, status = run_script("bin/restore", "--yes", *flags, dest, env: { "FAKE_KEY_CHECK" => "mismatch" })
      assert_equal 1, status.exitstatus, output
      assert_match(/^restore: Restored #{Regexp.escape(dest)}, but this database was written under a different SECRET_KEY_BASE; put the old one back in \.env before anyone signs in or edits\. The app is stopped/, output)
      assert_equal "hello", sqlite("#{@root}/storage/production.sqlite3", "select group_concat(body) from messages;")
      assert_equal "stopped", File.read("#{@root}/state").strip
      assert_no_match(/^compose up -d --wait web$/, File.read("#{@root}/log"))
    end
  end

  test "restore exits 1 without blaming the key when the check cannot run" do
    _, status = run_script("bin/backup")
    assert status.success?
    output, status = run_script("bin/restore", "--yes", only_backup, env: { "FAKE_KEY_CHECK" => "missing" })
    assert_equal 1, status.exitstatus, output
    assert_match(/Don't know how to build task 'parletto:key_check'/, output)
    assert_match(/^restore: Restored .*, but could not check it against SECRET_KEY_BASE \(see above\)/, output)
    assert_equal "stopped", File.read("#{@root}/state").strip
  end

  test "a restore that fails while copying the backup in says so and leaves the app stopped" do
    _, status = run_script("bin/backup", "--archive")
    assert status.success?
    archive = only_backup

    output, status = run_script("bin/restore", "--yes", archive, env: { "FAKE_FAIL" => "cp " })
    assert_not status.success?, output
    assert_match(/^restore: failed while replacing the data with #{Regexp.escape(archive)}, see above .*The app is stopped and only part of the backup is in place: don't start it, or it comes up empty or with files missing\. Free space \(docker compose run --rm --no-deps web df -h \/rails\/storage\)/, output)
    assert_equal "stopped", File.read("#{@root}/state").strip
    assert_no_match(/^compose up -d/, File.read("#{@root}/log"))
    assert_equal [ File.basename(archive) ], Dir.children(@backups), "the unpacked archive was left behind"
  end

  test "a restore that fails before touching the data doesn't say it was replaced" do
    _, status = run_script("bin/backup")
    assert status.success?
    output, status = run_script("bin/restore", "--yes", only_backup, env: { "FAKE_FAIL" => "stop web" })
    assert_not status.success?, output
    assert_no_match(/failed while replacing/, output)
    assert_equal "hello", sqlite("#{@root}/storage/production.sqlite3", "select group_concat(body) from messages;")
  end

  test "restore takes an archive from backup --archive and cleans up what it unpacked" do
    _, status = run_script("bin/backup", "--archive")
    assert status.success?
    archive = only_backup

    sqlite("#{@root}/storage/production.sqlite3", "insert into messages values ('after the backup');")
    File.delete("#{@root}/storage/ab/cd/abcd1234")

    output, status = run_script("bin/restore", "--yes", archive)
    assert status.success?, output
    assert_match(/^Restored #{Regexp.escape(archive)} and the app is up\.$/, output)
    assert_equal "hello", sqlite("#{@root}/storage/production.sqlite3", "select group_concat(body) from messages;")
    assert_equal "uploaded file", File.read("#{@root}/storage/ab/cd/abcd1234")
    assert_equal "running", File.read("#{@root}/state").strip
    assert_equal [ File.basename(archive) ], Dir.children(@backups)
  end

  test "restore refuses an archive that does not hold a backup and touches nothing" do
    FileUtils.mkdir_p("#{@root}/other")
    File.write("#{@root}/other/readme", "hi")
    FileUtils.mkdir_p(@backups)
    archive = "#{@backups}/20250101-000000.tar.gz"
    _, status = Open3.capture2e("tar", "-C", @root, "-czf", archive, "other")
    assert status.success?

    output, status = run_script("bin/restore", "--yes", archive)
    assert_not status.success?
    assert_match(/has no 20250101-000000\/ directory/, output)
    assert_equal [ File.basename(archive) ], Dir.children(@backups)
    assert_not File.exist?("#{@root}/log"), "docker compose was called"
  end

  test "restore --no-start leaves the app stopped" do
    _, status = run_script("bin/backup")
    assert status.success?
    output, status = run_script("bin/restore", "--yes", "--no-start", only_backup)
    assert status.success?, output
    assert_equal "stopped", File.read("#{@root}/state").strip
  end

  test "restore refuses a directory that is not a backup and touches nothing" do
    not_a_backup = "#{@root}/not-a-backup"
    FileUtils.mkdir_p(not_a_backup)
    output, status = run_script("bin/restore", "--yes", not_a_backup)
    assert_not status.success?
    assert_match(/does not look like a backup/, output)

    File.write("#{not_a_backup}/production.sqlite3", "not sqlite")
    output, status = run_script("bin/restore", "--yes", not_a_backup)
    assert_not status.success?
    assert_match(/is not a SQLite database/, output)

    assert_not File.exist?("#{@root}/log"), "docker compose was called"
  end

  test "with PostgreSQL, backup dumps the main database in the db service and copies the other databases" do
    File.write("#{@root}/pg", "hello from postgres")
    output, status = run_script("bin/backup", env: { "FAKE_DATABASE_URL" => PG_URL })
    assert status.success?, output

    dest = only_backup
    # production.sqlite3 left over from before the switch is not the live database.
    assert_equal %w[ab production.pgdump production_queue.sqlite3], Dir.children(dest).sort
    assert_equal "PGDMP hello from postgres", File.read("#{dest}/production.pgdump")
    assert_match(/^compose exec -T db pg_dump --format=custom --no-owner --dbname=#{Regexp.escape(PG_URL)}$/, File.read("#{@root}/log"))
  end

  test "with PostgreSQL, backup refuses when the db service is not running" do
    output, status = run_script("bin/backup", env: { "FAKE_DATABASE_URL" => PG_URL, "FAKE_DB_STOPPED" => "1" })
    assert_not status.success?
    assert_match(/no db service is running.*COMPOSE_FILE in \.env/, output)
    assert_not File.exist?(@backups)
  end

  test "with PostgreSQL, restore replaces the database through the db service and the rest in the volume" do
    File.write("#{@root}/pg", "before")
    _, status = run_script("bin/backup", env: { "FAKE_DATABASE_URL" => PG_URL })
    assert status.success?
    File.write("#{@root}/pg", "written after the backup")
    File.delete("#{@root}/storage/ab/cd/abcd1234")

    output, status = run_script("bin/restore", "--yes", only_backup, env: { "FAKE_DATABASE_URL" => PG_URL })
    assert status.success?, output
    assert_equal "before", File.read("#{@root}/pg").strip
    assert_equal "uploaded file", File.read("#{@root}/storage/ab/cd/abcd1234")
    assert_not File.exist?("#{@root}/storage/production.pgdump")
    assert_equal "running", File.read("#{@root}/state").strip
    log = File.read("#{@root}/log")
    assert_match(/^compose exec -T db psql .*-c DROP SCHEMA public CASCADE -c CREATE SCHEMA public$/, log)
    assert_match(/^compose exec -T db pg_restore --no-owner --exit-on-error --dbname=#{Regexp.escape(PG_URL)}$/, log)
    # Checked against the restored PostgreSQL database, before the app starts
    assert_operator log.index("pg_restore"), :<, log.index("parletto:key_check")
    assert_operator log.index("parletto:key_check"), :<, log.index("up -d --wait web")
  end

  # A full PostgreSQL volume cut short there leaves every row but no unique
  # indexes or foreign keys, which looks healthy once started (PCORE-552)
  test "with PostgreSQL, a restore that fails in pg_restore names the PostgreSQL volume and leaves the app stopped" do
    File.write("#{@root}/pg", "before")
    _, status = run_script("bin/backup", env: { "FAKE_DATABASE_URL" => PG_URL })
    assert status.success?

    output, status = run_script("bin/restore", "--yes", only_backup, env: { "FAKE_DATABASE_URL" => PG_URL, "FAKE_FAIL" => "pg_restore" })
    assert_not status.success?, output
    assert_match(/^restore: failed while replacing the data with .*the PostgreSQL volume, not the storage volume, needs free space.*don't start it, or it can look complete while indexes, uploads or rows are missing\. Free space \(docker compose run --rm --no-deps --entrypoint df db -h \/var\/lib\/postgresql\/data\) and run bin\/restore again\./, output)
    assert_no_match(/df -h \/rails\/storage/, output)
    assert_no_match(/^compose up -d --wait web$/, File.read("#{@root}/log"))
    assert_equal "uploaded file", File.read("#{@root}/storage/ab/cd/abcd1234")
  end

  test "with PostgreSQL, restore under a different SECRET_KEY_BASE exits 1 with the app stopped" do
    File.write("#{@root}/pg", "before")
    _, status = run_script("bin/backup", env: { "FAKE_DATABASE_URL" => PG_URL })
    assert status.success?

    output, status = run_script("bin/restore", "--yes", only_backup, env: { "FAKE_DATABASE_URL" => PG_URL, "FAKE_KEY_CHECK" => "mismatch" })
    assert_equal 1, status.exitstatus, output
    assert_match(/^restore: Restored .*, but this database was written under a different SECRET_KEY_BASE/, output)
    assert_equal "before", File.read("#{@root}/pg").strip
    # The fake's state follows `up -d --wait db` too, so read the log for web
    assert_no_match(/^compose up -d --wait web$/, File.read("#{@root}/log"))
  end

  test "restore refuses a backup of the other kind of database and touches nothing" do
    File.write("#{@root}/pg", "hello")
    _, status = run_script("bin/backup", env: { "FAKE_DATABASE_URL" => PG_URL })
    assert status.success?
    pg_backup = only_backup
    FileUtils.mv(pg_backup, "#{@root}/pg-backup")

    output, status = run_script("bin/restore", "--yes", "#{@root}/pg-backup")
    assert_not status.success?
    assert_match(/backup of a PostgreSQL install, but this install uses SQLite/, output)

    _, status = run_script("bin/backup")
    assert status.success?
    output, status = run_script("bin/restore", "--yes", only_backup, env: { "FAKE_DATABASE_URL" => PG_URL })
    assert_not status.success?
    assert_match(/backup of a SQLite install, but this install uses PostgreSQL/, output)

    assert_no_match(/compose stop/, File.read("#{@root}/log"))
    assert_equal "running", File.read("#{@root}/state").strip
  end

  test "restore without --yes refuses when not run from a terminal" do
    _, status = run_script("bin/backup")
    assert status.success?
    File.delete("#{@root}/log")
    output, status = run_script("bin/restore", only_backup)
    assert_not status.success?
    assert_match(/pass --yes/, output)
    assert_not File.exist?("#{@root}/log")
  end

  private
    def run_script(*args, env: {})
      env = { "PATH" => "#{@root}/bin:#{ENV.fetch("PATH")}", "FAKE_ROOT" => @root, "BACKUP_DIR" => @backups }.merge(env)
      Open3.capture2e(env, *args, chdir: Rails.root.to_s, stdin_data: "")
    end

    # A tar first on PATH that writes the archive with the real one, then exits
    # with +status+
    def fake_tar(status:)
      # `command` is a shell builtin; Linux has no /usr/bin/command to run it
      real = ENV.fetch("PATH").split(File::PATH_SEPARATOR).map { |dir| File.join(dir, "tar") }.find { |path| File.executable?(path) }
      File.write("#{@root}/bin/tar", <<~BASH)
        #!/usr/bin/env bash
        for a in "$@"; do [ "$a" = -cf ] && { "#{real}" "$@"; exit #{status}; }; done
        exec "#{real}" "$@"
      BASH
      File.chmod(0o755, "#{@root}/bin/tar")
    end

    def only_backup
      dirs = Dir.children(@backups)
      assert_equal 1, dirs.size, "expected one backup, got #{dirs.inspect}"
      "#{@backups}/#{dirs.first}"
    end

    def sqlite(path, sql)
      output, status = Open3.capture2e("sqlite3", path, sql)
      assert status.success?, output
      output.strip
    end
end
