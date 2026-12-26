namespace :parletto do
  # For servers without SMTP, where the forgot-password screen tells people to ask
  # the operator. Prints a one-time link instead of taking a password, so the new
  # password never ends up in shell history.
  desc "Print a one-time password reset link for EMAIL and sign that user out everywhere (BASE_URL=https://chat.example.com overrides the link host)"
  task reset_password: :environment do
    email = ENV["EMAIL"].to_s.strip
    abort "Usage: bin/rails parletto:reset_password EMAIL=person@example.com" if email.empty?

    user = User.find_by(email: email)
    abort "No user with email #{email}." unless user

    # Same as PasswordsController#update: a reset ends every existing session.
    user.sessions.destroy_all

    url_options = Rails.application.config.action_mailer.default_url_options.to_h.symbolize_keys
    url_options[:protocol] ||= Rails.application.config.force_ssl ? "https" : "http"
    if ENV["BASE_URL"].present?
      base = URI.parse(ENV["BASE_URL"])
      abort "BASE_URL must look like https://chat.example.com" unless base.host
      url_options = { protocol: base.scheme, host: base.host, port: base.port == base.default_port ? nil : base.port }
    elsif Rails.env.production? && ENV["ACTION_MAILER_HOST"].blank?
      warn "ACTION_MAILER_HOST is not set, so the link below uses #{url_options[:host]}. " \
        "Open the same path on your server's address, or run again with BASE_URL=http://localhost:3000."
    end

    link = Rails.application.routes.url_helpers.edit_password_url(user.password_reset_token, **url_options)
    expires_in = ActiveSupport::Duration.build(user.password_reset_token_expires_in).inspect

    puts "Signed #{user.email} out of all sessions."
    puts "Send them this link to choose a new password. It works once and expires in #{expires_in}:"
    puts link
  end

  # Read-only health check for self-hosters; all the work is in
  # Parletto::Doctor. Exits 1 when a check fails, 0 with only warnings.
  desc "Check this install's version and configuration (credentials, host, mail, storage, database, jobs) and print OK, WARN or FAIL for each (PARLETTO_UPDATE_CHECK=0 skips the release check)"
  task doctor: :environment do
    doctor = Parletto::Doctor.new
    puts doctor.report
    exit 1 if doctor.failed?
  end

  # parletto:doctor's "Secret key" check alone, for scripts: bin/restore runs
  # it after putting a backup in place. Exits 1 when it fails.
  desc "Check that the database was written under this SECRET_KEY_BASE (two-factor secrets decrypt, attachment signed ids verify); exits 1 if not"
  task key_check: :environment do
    results = Parletto::Doctor.new.secret_key_results
    results.each { |r| puts "#{r.status.to_s.upcase.ljust(4)}  #{r.name}  #{r.message}" }
    exit 1 if results.any? { |r| r.status == :fail }
  end

  namespace :feedback do
    # What people sent with "Send feedback", for an operator sweeping it from
    # a shell; Settings → Server health shows the same to server admins
    desc "Print the feedback sent after SINCE (an ISO date such as 2026-11-01, or 7d for the last 7 days; default 7d): parletto:feedback:list[SINCE]"
    task :list, [ :since ] => :environment do |_task, args|
      since = Parletto::FeedbackList.parse_since(args[:since])
      abort 'SINCE must be an ISO date such as 2026-11-01 or a number of days such as 7d: bin/rails "parletto:feedback:list[7d]"' unless since

      puts Parletto::FeedbackList.new(since).report
    end
  end

  namespace :db do
    # All the work is in Parletto::MoveToPostgres; see "Move from SQLite to
    # PostgreSQL" in README.md.
    desc "Copy the main SQLite database (SQLITE_DATABASE, default storage/production.sqlite3) into the empty PostgreSQL database DATABASE_URL points at, in one transaction, and check the row counts"
    task move_to_postgres: :environment do
      path = ENV["SQLITE_DATABASE"].presence || Rails.root.join("storage/production.sqlite3")
      begin
        Parletto::MoveToPostgres.new(sqlite_path: path).run
      rescue Parletto::MoveToPostgres::Error => e
        abort e.message
      end
      puts "Start the app (docker compose up -d) and check it with bin/rails parletto:doctor. #{path} is unchanged."
    end
  end

  namespace :two_factor do
    # For someone who lost both their authenticator app and their
    # recovery codes. Only the server operator can do this: an organization
    # owner must not be able to weaken an account that spans organizations.
    desc "Turn off two-factor sign-in for a user who lost their app and recovery codes: parletto:two_factor:reset[EMAIL]"
    task :reset, [ :email ] => :environment do |_task, args|
      abort 'Usage: bin/rails "parletto:two_factor:reset[person@example.com]"' if args[:email].blank?

      # find_by applies the email normalization, so this ignores case like sign-in does
      user = User.active.find_by(email: args[:email])
      abort "No user with email #{args[:email].strip}." unless user
      abort "Two-factor sign-in is already off for #{user.email}." unless user.two_factor_enabled?

      # Recorded with the user as actor, since there is no operator account
      User.transaction do
        user.disable_two_factor!
        AuditEvent.record_for_organizations_of!(user, action: "two_factor_disabled", metadata: { by: "operator" })
      end
      puts "Two-factor sign-in is now off for #{user.email}. They sign in with their password and can set it up again in Settings → About Me."
    end
  end

  namespace :import do
    # All the work is in SlackImport; see docs/slack-import.md.
    desc "Import a Slack workspace export (the zip, or the folder it unzips to) into an organization: parletto:import:slack[ORG_SLUG,/path/to/export.zip] (DRY_RUN=1 prints the summary and saves nothing; SLACK_IMPORT_FILES=1 copies the uploaded files, with SLACK_TOKEN when the export's links need one)"
    task :slack, [ :org_slug, :path ] => :environment do |_task, args|
      usage = 'Usage: bin/rails "parletto:import:slack[ORG_SLUG,/path/to/export.zip]"'
      abort usage if args[:org_slug].blank? || args[:path].blank?

      organization = Organization.find_by(slug: args[:org_slug])
      abort "No organization with slug #{args[:org_slug]}." unless organization

      import = SlackImport.new(organization: organization, path: args[:path], dry_run: ENV["DRY_RUN"] == "1",
                                copy_files: ENV["SLACK_IMPORT_FILES"] == "1")
      begin
        import.run
      rescue SlackImport::Error => e
        # What it committed before the error stays, created accounts included
        puts import.summary if import.saved_anything?
        abort e.message
      end

      puts import.dry_run? ? "Read #{args[:path]} for #{organization.name}." : "Imported #{args[:path]} into #{organization.name}."
      puts import.summary
      abort "Some channels were not imported, see above." if import.channel_errors.any?
    end

    # All the work is in OrganizationImport.
    desc "Import a Parletto organization export (JSON) into an organization: parletto:import:parletto[ORG_SLUG,/path/to/export.json] (IMPORT_KEEP_OWNERS=1 keeps exported owners as owners)"
    task :parletto, [ :org_slug, :path ] => :environment do |_task, args|
      usage = 'Usage: bin/rails "parletto:import:parletto[ORG_SLUG,/path/to/parletto-<slug>-<date>.json]"'
      abort usage if args[:org_slug].blank? || args[:path].blank?

      organization = Organization.find_by(slug: args[:org_slug])
      abort "No organization with slug #{args[:org_slug]}." unless organization

      begin
        import = OrganizationImport.new(organization: organization, path: args[:path],
                                        keep_owners: ENV["IMPORT_KEEP_OWNERS"] == "1").run
      rescue OrganizationImport::Error => e
        abort e.message
      end

      puts "Imported #{args[:path]} into #{organization.name}."
      puts import.summary
      abort "Some channels were not imported, see above." if import.channel_errors.any?
    end
  end
end
