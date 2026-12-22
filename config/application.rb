require_relative "boot"

require "rails/all"

# Require the gems listed in Gemfile, including any gems
# you've limited to :test, :development, or :production.
Bundler.require(*Rails.groups)

module ChatApp
  class Application < Rails::Application
    # Initialize configuration defaults for originally generated Rails version.
    config.load_defaults 8.1

    # Please, add to the `ignore` list any other `lib` subdirectories that do
    # not contain `.rb` files, or that should not be reloaded or eager loaded.
    # Common ones are `templates`, `generators`, or `middleware`, for example.
    config.autoload_lib(ignore: %w[assets middleware tasks])

    # Only fingerprinted assets keep the long public_file_server cache header;
    # robots.txt, icons and error pages get a short one (see the class).
    require_relative "../lib/middleware/public_file_cache_control"
    config.middleware.insert_before ActionDispatch::Static, PublicFileCacheControl

    # Incoming webhook tokens stay out of the request log (see the class).
    require_relative "../lib/middleware/incoming_webhook_token_filter"
    config.middleware.insert_before Rails::Rack::Logger, IncomingWebhookTokenFilter

    # Bot event polls log one line, and only when they return events (see the class).
    require_relative "../lib/middleware/quiet_bot_events_poll"
    config.middleware.insert_before Rails::Rack::Logger, QuietBotEventsPoll

    # The session cookie is only sent back when the request changed it, so a
    # stale request can't undo an organization switch (see the class).
    require_relative "../lib/middleware/unchanged_session_cookie_store"
    config.session_store UnchangedSessionCookieStore, key: "_chat_app_session"

    # Extra links a host adds to the organization settings sidebar, set in an
    # initializer (none by default; see docs/self-hosting.md "Add links to
    # organization settings"). Checked once every initializer has run.
    config.after_initialize do
      links = Rails.configuration.x.organization_settings_links.presence || []
      problem = if !links.is_a?(Array)
        "must be a list of links"
      else
        links.each_with_index.filter_map do |link, index|
          link = link.to_h.symbolize_keys if link.respond_to?(:to_h)
          unless link.is_a?(Hash) && link[:label].is_a?(String) && link[:label].present? &&
              link[:path].is_a?(String) && link[:path].start_with?("/")
            "entry #{index} needs a label and a path starting with \"/\", got #{link.inspect}"
          end
        end.first
      end
      if problem
        abort "config.x.organization_settings_links #{problem}. Fix the initializer and restart."
      end
    end

    # Who may sign up: open (default) or invite_only. See app/models/signup_policy.rb.
    # A bad value exits with one line and no backtrace, so it is the last thing
    # in `docker compose logs` while the container restarts.
    config.x.signup = ENV.fetch("PARLETTO_SIGNUP", "").strip.presence || "open"
    unless %w[ open invite_only ].include?(config.x.signup)
      abort "PARLETTO_SIGNUP must be open or invite_only, got #{config.x.signup.inspect}. " \
        "Fix it in .env (or -e) and restart."
    end

    # The away email (AwayDigestJob): minutes without a request or open tab
    # before someone counts as away, and the hours between two emails
    { away_minutes: [ "PARLETTO_AWAY_MINUTES", 30 ], digest_hours: [ "PARLETTO_DIGEST_HOURS", 24 ] }.each do |key, (name, default)|
      value = ENV.fetch(name, "").strip.presence || default.to_s
      unless value.match?(/\A[1-9]\d*\z/)
        abort "#{name} must be a whole number above 0, got #{value.inspect}. Fix it in .env (or -e) and restart."
      end
      config.x.public_send(:"#{key}=", value.to_i)
    end

    # Configuration for the application, engines, and railties goes here.
    #
    # These settings can be overridden in specific environments using the files
    # in config/environments, which are processed later.
    #
    # config.time_zone = "Central Time (US & Canada)"
    # config.eager_load_paths << Rails.root.join("extras")
  end
end
