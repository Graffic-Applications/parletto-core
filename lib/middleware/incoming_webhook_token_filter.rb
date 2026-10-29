# Keeps incoming webhook tokens (PCORE-229) out of the logs. The token is a
# path segment (/hooks/:token), and filter_parameters only covers parameters:
# the "Started POST" line logs the path itself. This sits before
# Rails::Rack::Logger, moves the token into the env for
# IncomingWebhooksController and leaves /hooks/[FILTERED] in the path.
class IncomingWebhookTokenFilter
  ENV_KEY = "parletto.incoming_webhook_token".freeze
  PATH = %r{\A/hooks/([^/?]+)}
  FILTERED = "[FILTERED]".freeze
  PATH_KEYS = %w[PATH_INFO REQUEST_PATH REQUEST_URI ORIGINAL_FULLPATH].freeze

  def initialize(app)
    @app = app
  end

  def call(env)
    token = env["PATH_INFO"].to_s[PATH, 1]
    if token && token != FILTERED
      env[ENV_KEY] = token
      PATH_KEYS.each do |key|
        env[key] = env[key].sub(PATH, "/hooks/#{FILTERED}") if env[key].is_a?(String)
      end
    end

    @app.call(env)
  end
end
