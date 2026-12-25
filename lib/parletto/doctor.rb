require "fugit" # Solid Queue's schedule parser, otherwise loaded with SolidQueue::RecurringTask
require "etc"
require "socket"
require "net/http"
require "json"

module Parletto
  # Health check for self-hosted installs, run by
  # bin/rails parletto:doctor. Each check reads the configuration, the
  # databases or the storage volume and returns one line: OK, WARN or FAIL with
  # a sentence on how to fix it. Nothing here writes to the databases, the
  # credentials or storage, and nothing sends mail. The only network calls go
  # to the R2/S3 bucket, only when one is configured, one GET of the latest
  # release from the GitHub API (unless PARLETTO_UPDATE_CHECK=0), and in
  # production a TCP connect to each push service. PARLETTO_DOCTOR_OFFLINE=1
  # skips the last two. The only other update check is UpdateNotice's, once a
  # day for server admins, through the same latest_release_tag.
  #
  # The report starts with a header naming the version, runtimes, database and
  # how Parletto is installed, so a pasted report is enough for a bug report.
  # Email addresses are redacted unless REDACT=0; no check prints a secret.
  class Doctor
    Result = Data.define(:status, :name, :message)
    # Why the version check could not ask GitHub, shown in its OK line
    UpdateCheckError = Class.new(StandardError)

    # Fugit schedule of one entry in config/recurring.yml, with the time zone
    # Solid Queue applies (SolidQueue::RecurringTask#parsed_schedule_with_time_zone).
    # Plain Ruby so it works without the solid_queue tables.
    RecurringSchedule = Data.define(:key, :schedule) do
      def next_time_after(time)
        cron = Fugit.parse(schedule, multi: :fail)
        if cron.respond_to?(:zone) && cron.zone.nil? && SolidQueue.time_zone.present?
          cron = Fugit.parse("#{cron.to_cron_s} #{SolidQueue.time_zone}", multi: :fail)
        end
        cron.next_time(time).utc
      end
    end

    LOCAL_HOSTS = %w[localhost 127.0.0.1 0.0.0.0 ::1 [::1]].freeze
    MIN_FREE_BYTES = 1.gigabyte
    # SolidQueue.process_alive_threshold, the age at which Solid Queue prunes a process
    HEARTBEAT_WINDOW = 5.minutes
    # A recurring task enqueues within seconds of its due time; this allows for
    # a busy dispatcher before calling it late.
    RECURRING_GRACE = 2.minutes
    # Where WebPushJob's pushes go, per vendor: [host, browser]
    PUSH_SERVICES = {
      "Google" => [ "fcm.googleapis.com", "Chrome" ],
      "Mozilla" => [ "updates.push.services.mozilla.com", "Firefox" ],
      "Apple" => [ "web.push.apple.com", "Safari" ]
    }.freeze
    PUSH_CONNECT_TIMEOUT = 3 # seconds
    # The newest published release. Anonymous, so while the repository is
    # private GitHub answers 404 and the check says it could not check.
    LATEST_RELEASE_URL = URI("https://api.github.com/repos/Graffic-Applications/parletto-core/releases/latest")
    UPDATE_CHECK_TIMEOUT = 3 # seconds
    RELEASE_TAG = /\Av?(\d+\.\d+\.\d+)\z/
    # With a cache (the Server health page passes Rails.cache), how long the
    # latest release, or why it could not be read, is kept before asking again
    LATEST_RELEASE_CACHE_KEY = "parletto/doctor/latest_release".freeze
    LATEST_RELEASE_TTL = 1.hour
    LATEST_RELEASE_ERROR_TTL = 5.minutes
    # bin/backup touches this file in the storage volume after each backup it
    # completes; bin/backup runs on the host, so the app can't see backups/
    BACKUP_MARKER = "storage/.last-backup".freeze
    BACKUP_MAX_AGE = 2.days
    # A server whose first user is younger than this is new, not un-backed-up
    FRESH_INSTALL_AGE = 48.hours
    # The fix when the data was written under another SECRET_KEY_BASE
    SECRET_KEY_MISMATCH = "this database was written under a different SECRET_KEY_BASE; put the old one back in .env before anyone signs in or edits".freeze

    # Keeps the first character and the domain: c***@example.net
    EMAIL = /\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)\b/

    def initialize(env: ENV, production: Rails.env.production?, now: Time.current, cache: nil)
      @env = env
      @production = production
      @now = now
      @cache = cache
    end

    # PARLETTO_UPDATE_CHECK=0 (or false, off, no) turns off every question to
    # GitHub about a newer release: this check and the admins' update notice
    def self.update_check_disabled?(env = ENV)
      %w[0 false off no].include?(env["PARLETTO_UPDATE_CHECK"].to_s.strip.downcase)
    end

    def redact?
      @env["REDACT"] != "0"
    end

    # The tag of the latest release, kept in the cache when there is one. A
    # failure is kept for a shorter time, so a private repository or no
    # network doesn't cost a timeout on every page load. UpdateNotice keeps
    # its own copy under another key, for a day.
    def latest_release_tag(cache_key: LATEST_RELEASE_CACHE_KEY, ttl: LATEST_RELEASE_TTL, error_ttl: LATEST_RELEASE_ERROR_TTL)
      return fetch_latest_release_tag unless @cache

      cached = @cache.read(cache_key)
      unless cached.is_a?(Hash)
        cached = begin
          { "tag" => fetch_latest_release_tag }
        rescue StandardError => e
          { "error" => e.is_a?(UpdateCheckError) ? e.message : e.class.name }
        end
        @cache.write(cache_key, cached, expires_in: cached["tag"] ? ttl : error_ttl)
      end
      raise UpdateCheckError, cached["error"] if cached["error"]
      cached["tag"]
    end

    def results
      @results ||= %i[version credentials secret_key host mail push storage backup database jobs].flat_map do |check|
        run_check(check)
      end
    end

    # Only the secret key check, for bin/rails parletto:key_check (bin/restore
    # runs it after putting a backup in place)
    def secret_key_results
      run_check(:secret_key)
    end

    def failed?
      results.any? { |r| r.status == :fail }
    end

    def report
      width = results.map { |r| r.name.length }.max
      lines = results.map { |r| "#{r.status.to_s.upcase.ljust(4)}  #{r.name.ljust(width)}  #{r.message}" }
      failures = results.count { |r| r.status == :fail }
      warnings = results.count { |r| r.status == :warn }
      summary = if failures.zero? && warnings.zero?
        "All checks passed."
      else
        "#{failures} #{"failure".pluralize(failures)}, #{warnings} #{"warning".pluralize(warnings)}."
      end
      report = [ *header, "", *lines, summary ].join("\n")
      redact? ? report.gsub(EMAIL, '\1***@\2') : report
    end

    def header
      version = "Parletto #{Parletto.full_version}"
      version += ": #{Parletto::VERSION} plus unreleased changes" if Parletto.version != Parletto::VERSION
      [
        "Parletto doctor (#{Rails.env})",
        version,
        "Ruby #{RUBY_VERSION}, Rails #{Rails.version}, Node #{node_version || "unknown"} (build), #{database_version}",
        "#{Etc.uname[:machine]}, #{install_method}",
        redact? ? "Email addresses are redacted (REDACT=0 shows them). Paste all of this into a bug report." : "Email addresses are shown (REDACT=0)."
      ]
    end

    private

    def result(status, name, message)
      Result.new(status: status, name: name, message: message)
    end

    def run_check(check)
      Array(send(:"check_#{check}"))
    rescue StandardError => e
      [ result(:fail, check.to_s.humanize, "The check itself failed (#{e.class}: #{e.message}).") ]
    end

    # The image records the Node that built the front end; in a checkout, the
    # Node on PATH builds it.
    def node_version
      Parletto.build_info["node"] || begin
        output = IO.popen([ "node", "--version" ], err: File::NULL, &:read).strip
        output if $?.success? && output.present?
      rescue SystemCallError
        nil
      end
    end

    def database_version
      connection = ActiveRecord::Base.connection
      case connection.adapter_name
      when /sqlite/i then "SQLite #{connection.select_value("SELECT sqlite_version()")}"
      when /postg/i then "PostgreSQL #{connection.select_value("SHOW server_version")}"
      else connection.adapter_name
      end
    rescue StandardError => e
      "database unreachable (#{e.class})"
    end

    # docker-compose.yml sets PARLETTO_INSTALL=compose; Kamal sets
    # KAMAL_CONTAINER_NAME in the containers it runs.
    def install_method
      if @env["PARLETTO_INSTALL"] == "compose" then "Docker Compose"
      elsif @env["KAMAL_CONTAINER_NAME"].present? then "Kamal"
      elsif in_container? then "Docker (docker run)"
      else "from source"
      end
    end

    def in_container?
      File.exist?("/.dockerenv")
    end

    # Compares this version with the latest GitHub release. Never a FAIL: an
    # older version is a WARN, and anything that keeps it from asking GitHub
    # (a private repository's 404, a 403 rate limit, a timeout, no network) is
    # an OK line saying it could not check.
    def check_version
      if self.class.update_check_disabled?(@env)
        return result(:ok, "Version", "Not checked for a newer release (PARLETTO_UPDATE_CHECK=#{@env["PARLETTO_UPDATE_CHECK"].to_s.strip}).")
      elsif @env["PARLETTO_DOCTOR_OFFLINE"] == "1"
        return result(:ok, "Version", "Not checked for a newer release (PARLETTO_DOCTOR_OFFLINE=1).")
      end

      tag = latest_release_tag
      latest = Gem::Version.new(tag[RELEASE_TAG, 1])
      current = Gem::Version.new(Parletto::VERSION)
      running = "This runs #{Parletto.full_version}"
      if current < latest
        result(:warn, "Version", "#{running}; the latest release is #{tag}. Read its CHANGELOG entry and upgrade as in UPGRADING.md (back up first).")
      elsif current > latest
        result(:ok, "Version", "#{running}, newer than the latest release (#{tag}).")
      elsif Parletto.version != Parletto::VERSION
        result(:ok, "Version", "#{running}: main after #{tag}, the latest release.")
      else
        result(:ok, "Version", "#{running}, the latest release.")
      end
    rescue StandardError => e
      result(:ok, "Version", "Could not check for a newer release (#{e.is_a?(UpdateCheckError) ? e.message : e.class}). See the releases page, https://github.com/Graffic-Applications/parletto-core/releases, or set PARLETTO_UPDATE_CHECK=0 to skip this.")
    end

    # The tag of the latest release, such as "v0.1.2". Sends no data about
    # the install: one anonymous GET with a short timeout.
    def fetch_latest_release_tag
      response = Net::HTTP.start(LATEST_RELEASE_URL.host, LATEST_RELEASE_URL.port, use_ssl: true,
                                 open_timeout: UPDATE_CHECK_TIMEOUT, read_timeout: UPDATE_CHECK_TIMEOUT,
                                 ssl_timeout: UPDATE_CHECK_TIMEOUT) do |http|
        http.get(LATEST_RELEASE_URL.request_uri, "Accept" => "application/vnd.github+json", "User-Agent" => "parletto-doctor")
      end
      raise UpdateCheckError, "GitHub answered HTTP #{response.code}" unless response.code == "200"

      tag = JSON.parse(response.body).then { |data| data.is_a?(Hash) ? data["tag_name"].to_s : "" }
      raise UpdateCheckError, "unexpected release tag #{tag.inspect}" unless tag.match?(RELEASE_TAG)
      tag
    end

    def check_credentials
      if Rails.application.secret_key_base.blank?
        return result(:fail, "Credentials", "secret_key_base is missing: add SECRET_KEY_BASE=$(openssl rand -hex 64) to .env, or secret_key_base to the credentials.")
      end

      source = if @env["SECRET_KEY_BASE"].present? then "SECRET_KEY_BASE"
      elsif Rails.application.credentials.secret_key_base.present? then "the credentials"
      else "generated for #{Rails.env}"
      end
      keys = if Rails.application.credentials.dig(:active_record_encryption, :primary_key).present?
        "two-factor encryption keys come from the credentials"
      else
        "two-factor encryption keys are derived from it"
      end
      previous = if @env["SECRET_KEY_BASE_PREVIOUS"].present?
        "; SECRET_KEY_BASE_PREVIOUS is set, so what was signed or encrypted under the old key still reads (see Secret key)"
      end
      result(:ok, "Credentials", "secret_key_base is set (#{source}); #{keys}#{previous}.")
    end

    # A backup restored under a new SECRET_KEY_BASE looks healthy, but its
    # two-factor secrets no longer decrypt and its attachment sgids no longer
    # verify, so the next edit of a message drops (and purges) its files.
    # Reads one of each; changes nothing. FAILs when the data doesn't match the
    # key, and WARNs when it only reads under SECRET_KEY_BASE_PREVIOUS, until
    # it has been re-signed and re-encrypted under the current key.
    def check_secret_key
      checked = []
      previous = []
      if (user = User.where.not(otp_secret: nil).order(:id).first)
        begin
          user.otp_secret
          checked << "a two-factor secret decrypts"
          previous << "a two-factor secret" unless otp_secret_decrypts_under_current_key?(user)
        rescue ActiveRecord::Encryption::Errors::Decryption
          return result(:fail, "Secret key", "A two-factor secret does not decrypt: #{SECRET_KEY_MISMATCH}.")
        end
      end

      if (sgid = stored_attachment_sgid)
        unless attachment_sgid_verifies?(sgid)
          return result(:fail, "Secret key", "A message attachment's signed id does not verify: #{SECRET_KEY_MISMATCH}.")
        end
        checked << "a message attachment's signed id verifies"
        previous << "a message attachment's signed id" unless attachment_sgid_verifies?(sgid, verifier: current_sgid_verifier)
      end

      if previous.any?
        result(:warn, "Secret key", "#{previous.to_sentence.upcase_first} only #{previous.one? ? "reads" : "read"} under SECRET_KEY_BASE_PREVIOUS: " \
          "when convenient, re-sign and re-encrypt what the old key wrote (DEPLOYMENT.md#change-secret_key_base), then remove SECRET_KEY_BASE_PREVIOUS.")
      elsif checked.empty?
        result(:ok, "Secret key", "Nothing encrypted or signed yet to check SECRET_KEY_BASE against.")
      else
        no_longer_needed = ", under the current key alone, so SECRET_KEY_BASE_PREVIOUS can be removed" if @env["SECRET_KEY_BASE_PREVIOUS"].present?
        result(:ok, "Secret key", "The data matches SECRET_KEY_BASE: #{checked.to_sentence}#{no_longer_needed}.")
      end
    end

    # Under the current key alone, without the SECRET_KEY_BASE_PREVIOUS
    # fallback the attribute reads with
    def otp_secret_decrypts_under_current_key?(user)
      key_provider = ActiveRecord::Encryption::DerivedSecretKeyProvider.new(ActiveRecord::Encryption.config.primary_key)
      ActiveRecord::Encryption.encryptor.decrypt(user.read_attribute_before_type_cast(:otp_secret), key_provider: key_provider)
      true
    rescue ActiveRecord::Encryption::Errors::Decryption
      false
    end

    # The verifier globalid builds from the current key, without the
    # SECRET_KEY_BASE_PREVIOUS fallback
    def current_sgid_verifier
      GlobalID::Verifier.new(Rails.application.key_generator.generate_key("signed_global_ids"))
    end

    # The sgid of a file attached to the oldest message or edit that has one;
    # mentions are attachments too, but are matched by content instead.
    # Oldest, because messages posted after a key change carry new-key sgids
    # and would hide the mismatch; after rotating the key on purpose,
    # AttachmentEmbedBackfill re-signs the old ones by their url key.
    def stored_attachment_sgid
      ActionText::RichText.where(record_type: %w[Message MessageEdit], name: "content")
        .where("body LIKE ?", "%sgid=%").order(id: :asc).limit(20).each do |rich_text|
        html = rich_text.read_attribute_before_type_cast(:body).to_s
        node = ActionText::Fragment.wrap(html).find_all(ActionText::Attachment.tag_name).find do |n|
          n["sgid"].present? && n["content-type"] != "text/x-mention"
        end
        return node["sgid"] if node
      end
      nil
    end

    # Only the signature, as AttachmentRelink#located_blob reads it, so
    # a blob deleted since is not mistaken for a different key
    def attachment_sgid_verifies?(sgid, verifier: SignedGlobalID.verifier)
      SignedGlobalID.parse(sgid, for: ActionText::Attachable::LOCATOR_NAME, verifier: verifier).present? ||
        SignedGlobalID.parse(sgid, verifier: verifier).present?
    end

    # The links in invitation and password-reset emails, built from the same
    # options as the mailers (ACTION_MAILER_HOST in production). Links shown in
    # the app (invite and join links, exports) use the request's host instead,
    # so an unset or local host only FAILs once SMTP sends emails; until then,
    # as on a fresh Compose quick start, it is a WARN. A local host with SMTP
    # and DISABLE_SSL=true is a local trial capturing mail (Mailpit): a WARN.
    def check_host
      options = ActionMailer::Base.default_url_options.to_h.symbolize_keys
      host = options[:host].to_s
      if host.blank?
        return result(:fail, "Host", "No host for links in emails: set ACTION_MAILER_HOST to the address people use, such as chat.example.com.")
      end

      options[:protocol] ||= Rails.application.config.force_ssl ? "https" : "http"
      url = Rails.application.routes.url_helpers.root_url(**options)
      parsed = URI.parse(url)
      smtp = SmtpSettings.new(env: @env).configured?

      if @production && host == "example.com" && @env["ACTION_MAILER_HOST"].blank?
        if smtp
          result(:fail, "Host", "ACTION_MAILER_HOST is not set, so invitation and password-reset links point at example.com: set it to the address people use, such as chat.example.com.")
        else
          result(:warn, "Host", "ACTION_MAILER_HOST is not set; it only matters once you set up SMTP, because links in emails would point at example.com. Set it to the address people use before enabling mail.")
        end
      elsif @production && LOCAL_HOSTS.include?(parsed.host)
        if smtp && @env["DISABLE_SSL"] == "true"
          result(:warn, "Host", "Links in emails point at #{url}, so mail links only work on this machine: fine for a local trial (DISABLE_SSL=true) that captures mail, for example with Mailpit. On a server, set ACTION_MAILER_HOST to the address people use.")
        elsif smtp
          result(:fail, "Host", "Links in emails point at #{url}, which only works on the server itself: set ACTION_MAILER_HOST to the address people use.")
        else
          result(:warn, "Host", "Links in emails would point at #{url}, which only works on the server itself; it only matters once you set up SMTP. Set ACTION_MAILER_HOST to the address people use before enabling mail.")
        end
      else
        result(:ok, "Host", "Invitation and password-reset links start with #{url}.")
      end
    rescue URI::InvalidURIError
      result(:fail, "Host", "#{host.inspect} is not a valid host: set ACTION_MAILER_HOST to a host name such as chat.example.com.")
    end

    # Same source as config/environments/production.rb. No mail is sent.
    def check_mail
      smtp = SmtpSettings.new(env: @env)
      unless smtp.configured?
        return result(:warn, "Mail", "SMTP is not configured: invitations, password resets and away emails are not sent (share invite links by hand, reset passwords with bin/rails parletto:reset_password; members see that away emails are off in their notification settings). Set SMTP_ADDRESS to send them, see DEPLOYMENT.md#email-smtp.")
      end

      settings = smtp.settings
      server = "#{settings[:address]}:#{settings[:port]}"
      if settings[:user_name].present? && settings[:password].blank?
        result(:warn, "Mail", "SMTP server #{server} has a user name but no password: set SMTP_PASSWORD, or remove SMTP_USERNAME for a relay without login.")
      elsif smtp.from_address == SmtpSettings::DEFAULT_FROM
        result(:warn, "Mail", "SMTP server #{server} is set, but mail is sent from #{SmtpSettings::DEFAULT_FROM}, which most servers refuse: set SMTP_FROM.")
      else
        result(:ok, "Mail", "SMTP server #{server}, sending from #{smtp.from_address}.")
      end
    end

    # Web Push needs HTTPS: browsers only offer push on a secure
    # origin. Same switch as config/environments/production.rb.
    def check_push
      [ check_https, check_web_push_key, check_push_reachability ]
    end

    def check_https
      if @production && @env["DISABLE_SSL"] == "true"
        result(:warn, "HTTPS", "HTTPS is not enforced (DISABLE_SSL=true): secure cookies and HSTS are off. Browsers allow notifications when Parletto is closed only on https:// or http://localhost. Fine on http://localhost; on a server, serve HTTPS and remove DISABLE_SSL (see DEPLOYMENT.md#tls).")
      else
        result(:ok, "HTTPS", @production ? "HTTPS is enforced, with secure cookies and HSTS." : "Not checked outside production.")
      end
    end

    # Builds the key the way the app does (WebPushKeys.public_key), so a bad
    # credentials value fails here rather than when someone turns on push.
    def check_web_push_key
      WebPushKeys.public_key
      if Rails.application.credentials.dig(:web_push, :vapid_private_key).present?
        result(:ok, "Push", "Web Push key from the web_push credentials.")
      else
        result(:ok, "Push", "Web Push key derived from secret_key_base (changing it makes everyone opt in again).")
      end
    rescue StandardError => e
      result(:fail, "Push", "The Web Push key could not be built (#{e.class}): fix the web_push credentials or remove them to derive the key.")
    end

    # A TCP connect to each browser vendor's push service, no request sent.
    # Only a WARN: a push service outage is not the install's fault.
    def check_push_reachability
      if @env["PARLETTO_DOCTOR_OFFLINE"] == "1"
        return result(:ok, "Push", "Push services not checked (PARLETTO_DOCTOR_OFFLINE=1).")
      elsif !@production
        return result(:ok, "Push", "Push services not checked outside production.")
      elsif @env["DISABLE_SSL"] == "true"
        return result(:ok, "Push", "Push services not checked with DISABLE_SSL=true.")
      end

      unreachable = PUSH_SERVICES.reject { |_vendor, (host, _browser)| push_service_reachable?(host) }
      if unreachable.empty?
        result(:ok, "Push", "Push services reachable (#{PUSH_SERVICES.keys.join(", ")}).")
      else
        hosts = unreachable.map { |vendor, (host, _browser)| "#{host} (#{vendor})" }
        browsers = unreachable.values.map(&:last)
        result(:warn, "Push", "Could not connect to #{hosts.to_sentence} on port 443: devices on #{browsers.to_sentence(two_words_connector: " or ", last_word_connector: " or ")} get no notifications when Parletto is closed. " \
          "Allow outbound HTTPS to #{unreachable.one? ? "it" : "them"} through the firewall or proxy, see docs/self-hosting.md#notifications-when-parletto-is-closed.")
      end
    end

    def push_service_reachable?(host)
      Socket.tcp(host, 443, connect_timeout: PUSH_CONNECT_TIMEOUT, resolv_timeout: PUSH_CONNECT_TIMEOUT) { true }
    rescue SystemCallError, SocketError, IO::TimeoutError
      false
    end

    def check_storage
      [ check_database_directories, check_upload_storage, check_free_space, *check_buckets ].compact
    end

    def check_database_directories
      paths = sqlite_configs.map { |config| File.expand_path(config.database, Rails.root) }
      return if paths.empty?

      bad = paths.map { |path| File.dirname(path) }.uniq.reject { |dir| File.directory?(dir) && File.writable?(dir) }
      bad += paths.select { |path| File.exist?(path) && !File.writable?(path) }
      if bad.any?
        result(:fail, "Databases", "Not writable: #{bad.join(", ")}. Mount the storage volume and make it writable for the app's user (rails in the Docker image).")
      else
        result(:ok, "Databases", "#{paths.size} SQLite #{"database".pluralize(paths.size)} in #{paths.map { |p| File.dirname(p) }.uniq.join(", ")}, writable.")
      end
    end

    def check_upload_storage
      service = ActiveStorage::Blob.service
      return unless service.class.name == "ActiveStorage::Service::DiskService"

      root = service.root.to_s
      # The disk service creates its root on the first upload, so a missing
      # root is fine as long as it can be created.
      dir = File.directory?(root) ? root : File.dirname(root)
      if File.directory?(dir) && File.writable?(dir)
        result(:ok, "Uploads", "Stored on local disk in #{root}, writable.")
      else
        result(:fail, "Uploads", "#{root} is not writable: uploads will fail. Mount the storage volume and make it writable for the app's user.")
      end
    end

    def check_free_space
      path = storage_path
      free = free_bytes(path)
      if free.nil?
        result(:warn, "Disk space", "Could not read the free space under #{path} (df failed).")
      elsif free < MIN_FREE_BYTES
        result(:warn, "Disk space", "Only #{ActiveSupport::NumberHelper.number_to_human_size(free)} free under #{path}: SQLite and uploads stop working when the disk fills. Free some space or grow the volume.")
      else
        result(:ok, "Disk space", "#{ActiveSupport::NumberHelper.number_to_human_size(free)} free under #{path}.")
      end
    end

    # One HEAD request per R2/S3 bucket in use; none when uploads stay on disk.
    def check_buckets
      s3_services.map do |name, service|
        bucket = service.bucket.name
        begin
          service.client.client.head_bucket(bucket: bucket)
          result(:ok, "Bucket #{name}", "Reached bucket #{bucket}.")
        rescue StandardError => e
          result(:fail, "Bucket #{name}", "Could not reach bucket #{bucket} (#{e.class.name.demodulize}: #{e.message.presence || "no message"}): check the #{name} bucket, endpoint and keys in the credentials. Uploads fail until it works.")
        end
      end
    end

    # Only Docker Compose installs back up with bin/backup, which leaves a
    # marker in the storage volume. Never a FAIL: the app runs without backups.
    def check_backup
      return unless @env["PARLETTO_INSTALL"] == "compose"

      fix = "Run bin/backup on the host, and nightly from cron, see README.md#back-up-and-restore."
      marker = backup_marker_path
      restored_at = File.exist?(restore_marker_path) ? File.mtime(restore_marker_path) : nil
      # bin/restore never brings a .last-backup along, so a restore with no
      # backup since says what was restored rather than "no backup".
      if restored_at && (!File.exist?(marker) || File.mtime(marker) < restored_at)
        stamp = File.read(restore_marker_path).lines.first.to_s.strip
        from = stamp.present? ? "the #{stamp} backup" : "a backup"
        return result(:warn, "Last backup", "Restored from #{from} #{age_in_words(@now - restored_at)} ago (#{restored_at.utc.strftime("%Y-%m-%d %H:%M UTC")}); no backup made on this server since. #{fix}")
      end
      unless File.exist?(marker)
        return result(:warn, "Last backup", "No backup yet on this server. #{fix}") if fresh_install?
        return result(:warn, "Last backup", "No backup made with bin/backup is on record (copies of bin/backup older than this version don't record one). #{fix}")
      end

      at = File.mtime(marker)
      ago = age_in_words(@now - at)
      if at < @now - BACKUP_MAX_AGE
        result(:warn, "Last backup", "The last backup with bin/backup was #{ago} ago (#{at.utc.strftime("%Y-%m-%d %H:%M UTC")}). #{fix}")
      else
        result(:ok, "Last backup", "The last backup with bin/backup was #{ago} ago (#{at.utc.strftime("%Y-%m-%d %H:%M UTC")}).")
      end
    end

    # Setup always creates the first user, so no user older than 2 days means a
    # new server rather than one backed up by an older copy of bin/backup.
    # Before migrations there is no users table: that is a new server too.
    def fresh_install?
      oldest = User.minimum(:created_at)
      oldest.nil? || oldest > @now - FRESH_INSTALL_AGE
    rescue StandardError
      true
    end

    def backup_marker_path
      Rails.root.join(BACKUP_MARKER).to_s
    end

    # Written by bin/restore: the restored backup's stamp, at the restore's time
    def restore_marker_path
      File.join(File.dirname(backup_marker_path), ".last-restore")
    end

    # "5 minutes", "3 hours", "4 days"
    def age_in_words(seconds)
      minutes = [ (seconds / 60).floor, 0 ].max
      if minutes < 60 then "#{minutes} #{"minute".pluralize(minutes)}"
      elsif minutes < 48 * 60 then "#{minutes / 60} #{"hour".pluralize(minutes / 60)}"
      else "#{minutes / (24 * 60)} #{"day".pluralize(minutes / (24 * 60))}"
      end
    end

    # Only the primary database has migrations; the cache, queue and cable
    # databases are loaded from their schema files by db:prepare.
    def check_database
      connection = ActiveRecord::Base.connection
      results = []
      pending = connection.pool.migration_context.pending_migration_versions.sort
      results << if pending.any?
        shown = pending.first(3).join(", ") + (pending.size > 3 ? ", ..." : "")
        result(:fail, "Migrations", "#{pending.size} pending #{"migration".pluralize(pending.size)} (#{shown}): the app expects a newer database schema. " \
          "Restart the container to run them (docker compose up -d runs bin/rails db:prepare), or run bin/rails db:migrate, see UPGRADING.md.")
      else
        result(:ok, "Migrations", "The database schema is up to date.")
      end

      # SQLite only; PostgreSQL and others have no PRAGMA and are not checked here.
      if connection.adapter_name.match?(/sqlite/i)
        integrity = connection.select_values("PRAGMA integrity_check")
        results << if integrity == [ "ok" ]
          result(:ok, "Integrity", "PRAGMA integrity_check is ok.")
        else
          result(:fail, "Integrity", "PRAGMA integrity_check reported problems (#{integrity.first(3).join("; ")}): stop the app and restore the newest good backup with bin/restore, see README → Back up and restore.")
        end
      end
      results
    rescue ActiveRecord::ConnectionNotEstablished => e
      result(:fail, "Database", database_unreachable_message(e))
    end

    # Names where it tried to connect, never the password in DATABASE_URL.
    def database_unreachable_message(error)
      config = ActiveRecord::Base.connection_db_config
      reason = error.message.lines.first.to_s.strip
      if config.adapter.to_s.match?(/postg/i)
        where = [ config.host.presence || "localhost", config.configuration_hash[:port] ].compact.join(":")
        "Could not connect to PostgreSQL at #{where} (#{reason}): Parletto can't serve anything until it can. " \
          "With docker-compose.postgres.yml, docker compose ps db shows whether it runs, docker compose logs db says why it stopped, " \
          "and docker compose up -d starts it. Otherwise check DATABASE_URL in .env."
      else
        "Could not open the database #{config.database} (#{reason}): check that the storage volume is mounted and writable."
      end
    end

    def check_jobs
      unless solid_queue?
        return result(:ok, "Jobs", "Not checked: Active Job uses the #{queue_adapter_name} adapter here, not Solid Queue.")
      end

      fix = "Set SOLID_QUEUE_IN_PUMA=true or start a bin/jobs container, see DEPLOYMENT.md#background-jobs-required."
      alive = queue_processes.select { |process| process.last_heartbeat_at >= @now - HEARTBEAT_WINDOW }
      if alive.none? { |process| process.kind == "Worker" }
        return result(:fail, "Jobs", "No Solid Queue worker has checked in for #{HEARTBEAT_WINDOW.inspect}: background jobs are not running. #{fix}")
      end

      schedules = recurring_schedules
      return result(:ok, "Jobs", "#{alive.size} Solid Queue #{"process".pluralize(alive.size)} running.") if schedules.empty?

      scheduler = alive.select { |process| process.kind == "Scheduler" }.max_by(&:created_at)
      late = if scheduler
        runs = last_recurring_runs
        schedules.select do |task|
          # A task is late if its next run after the last one (or after the
          # scheduler started, which does not catch up on missed runs) has passed.
          since = [ runs[task.key], scheduler.created_at ].compact.max
          task.next_time_after(since) < @now - RECURRING_GRACE
        end
      else
        schedules
      end

      if late.any?
        result(:fail, "Jobs", "Recurring jobs not running: reminders, send-later and cleanup will not fire (late: #{late.map(&:key).join(", ")}). #{fix}")
      else
        result(:ok, "Jobs", "#{alive.size} Solid Queue #{"process".pluralize(alive.size)} running; #{schedules.size} recurring #{"task".pluralize(schedules.size)} on schedule.")
      end
    end

    def solid_queue?
      Rails.application.config.active_job.queue_adapter.to_s == "solid_queue"
    end

    def queue_adapter_name
      Rails.application.config.active_job.queue_adapter
    end

    def queue_processes
      SolidQueue::Process.all.to_a
    end

    # Newest run_at per task key. Solid Queue deletes these with the finished
    # jobs after a day, by which time every task in config/recurring.yml has
    # run again.
    def last_recurring_runs
      SolidQueue::RecurringExecution.group(:task_key).maximum(:run_at)
    end

    # The entries the scheduler loads, read like SolidQueue::Configuration does.
    def recurring_schedules
      return [] if ActiveModel::Type::Boolean.new.cast(@env["SOLID_QUEUE_SKIP_RECURRING"])

      path = Rails.root.join(@env["SOLID_QUEUE_RECURRING_SCHEDULE"].presence || "config/recurring.yml")
      return [] unless File.exist?(path)

      config = YAML.load(ERB.new(File.read(path)).result, aliases: true) || {}
      tasks = config[Rails.env] || {}
      tasks.filter_map do |key, options|
        RecurringSchedule.new(key: key, schedule: options["schedule"]) if options.is_a?(Hash) && options["schedule"]
      end
    end

    def sqlite_configs
      ActiveRecord::Base.configurations.configs_for(env_name: Rails.env)
        .select { |config| config.adapter.to_s.include?("sqlite") && config.database.present? && config.database != ":memory:" }
    end

    # The directory holding the primary database, or Rails' storage/ without SQLite.
    def storage_path
      primary = sqlite_configs.first
      primary ? File.dirname(File.expand_path(primary.database, Rails.root)) : Rails.root.join("storage").to_s
    end

    def free_bytes(path)
      output = IO.popen([ "df", "-Pk", path ], err: File::NULL, &:read)
      return unless $?.success?

      available_kb = output.lines.last.to_s.split[3]
      Integer(available_kb, exception: false)&.*(1024)
    rescue SystemCallError
      nil
    end

    # The default service (r2 when R2 is configured, see production.rb) and the
    # user photos bucket User uses when it has its own. Compared by class name
    # because Active Storage only loads the S3 service when one is configured.
    def s3_services
      services = { ActiveStorage::Blob.service.name.to_s => ActiveStorage::Blob.service }
      if Rails.application.credentials.dig(:r2_user_photos, :bucket).present?
        services["r2_user_photos"] = ActiveStorage::Blob.services.fetch(:r2_user_photos)
      end
      services.select { |_name, service| service.class.name == "ActiveStorage::Service::S3Service" }
    end
  end
end
