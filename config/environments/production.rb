require "active_support/core_ext/integer/time"
require_relative "../../lib/smtp_settings"

Rails.application.configure do
  # Settings specified here will take precedence over those in config/application.rb.

  # Code is not reloaded between requests.
  config.enable_reloading = false

  # Eager load code on boot for better performance and memory savings (ignored by Rake tasks).
  config.eager_load = true

  # Full error reports are disabled.
  config.consider_all_requests_local = false

  # Turn on fragment caching in view templates.
  config.action_controller.perform_caching = true

  # Cache digest-stamped assets (/assets, /vite) for a year. Other files in public/
  # get a short max-age from PublicFileCacheControl (lib/middleware/public_file_cache_control.rb).
  config.public_file_server.headers = { "cache-control" => "public, max-age=#{1.year.to_i}, immutable" }

  # Enable serving of images, stylesheets, and JavaScripts from an asset server.
  # config.asset_host = "http://assets.example.com"

  # Store uploaded files on Cloudflare R2 when R2 credentials are set (see config/storage.yml),
  # otherwise on local disk under storage/.
  config.active_storage.service = Rails.application.credentials.dig(:r2, :bucket).present? ? :r2 : :local

  # SSL is enforced unless DISABLE_SSL=true. Only disable it for a local trial on
  # http://localhost or behind a reverse proxy that serves the app over plain HTTP.
  ssl = ENV["DISABLE_SSL"] != "true"

  # Assume all access to the app is happening through a SSL-terminating reverse proxy.
  config.assume_ssl = ssl

  # Force all access to the app over SSL, use Strict-Transport-Security, and use secure cookies.
  config.force_ssl = ssl

  # Skip http-to-https redirect for the default health check endpoint.
  config.ssl_options = { redirect: { exclude: ->(request) { request.path == "/up" } } }

  # Log to STDOUT with the current request id as a default log tag.
  config.log_tags = [ :request_id ]
  config.logger   = ActiveSupport::TaggedLogging.logger(STDOUT)

  # Change to "debug" to log everything (including potentially personally-identifiable information!).
  config.log_level = ENV.fetch("RAILS_LOG_LEVEL", "info")

  # Prevent health checks from clogging up the logs.
  config.silence_healthcheck_path = "/up"

  # Don't log any deprecations.
  config.active_support.report_deprecations = false

  # Replace the default in-process memory cache store with a durable alternative.
  config.cache_store = :solid_cache_store

  # Replace the default in-process and non-durable queuing backend for Active Job.
  config.active_job.queue_adapter = :solid_queue
  config.solid_queue.connects_to = { database: { writing: :queue } }

  # Raise email delivery errors in production for debugging.
  # Set this to false to ignore bad email addresses and suppress delivery errors.
  config.action_mailer.raise_delivery_errors = true

  # Set host to be used by links generated in mailer templates.
  # Configure via ACTION_MAILER_HOST environment variable
  # Example: ACTION_MAILER_HOST=chat.example.com
  config.action_mailer.default_url_options = {
    host: ENV.fetch("ACTION_MAILER_HOST") { "example.com" }
  }

  # SMTP comes from SMTP_* environment variables, then from smtp/* credentials
  # (see lib/smtp_settings.rb and config/credentials.example.yml). With neither,
  # mail is not sent and the invite and password-reset screens say so.
  smtp = SmtpSettings.new
  config.action_mailer.delivery_method = :smtp
  if smtp.configured?
    config.action_mailer.smtp_settings = smtp.settings
  else
    config.x.mail_configured = false
    config.action_mailer.perform_deliveries = false
    config.after_initialize do
      # Warn once per boot: skip rake tasks such as the entrypoint's db:prepare.
      next if defined?(Rake.application) && Rake.application.top_level_tasks.any?

      Rails.logger.warn "SMTP not configured: invitation, password-reset and away emails will not be sent. " \
        "Set SMTP_ADDRESS (see DEPLOYMENT.md#email-smtp)."
    end
  end

  # Enable locale fallbacks for I18n (makes lookups for any locale fall back to
  # the I18n.default_locale when a translation cannot be found).
  config.i18n.fallbacks = true

  # Do not dump schema after migrations.
  config.active_record.dump_schema_after_migration = false

  # Only use :id for inspections in production.
  config.active_record.attributes_for_inspect = [ :id ]

  # Enable DNS rebinding protection and other `Host` header attacks.
  # config.hosts = [
  #   "example.com",     # Allow requests from example.com
  #   /.*\.example\.com/ # Allow requests from subdomains like `www.example.com`
  # ]
  #
  # Skip DNS rebinding protection for the default health check endpoint.
  # config.host_authorization = { exclude: ->(request) { request.path == "/up" } }
end
