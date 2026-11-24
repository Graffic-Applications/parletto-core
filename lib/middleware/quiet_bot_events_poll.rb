# Keeps bot event polls out of the request log, as silence_healthcheck_path
# does for /up. A bot polls GET /api/v1/bot/events every few seconds, so its
# "Started" and "Completed" lines once filled most of the production log.
# Rails::Rack::Logger writes "Started" before the controller knows whether
# there are events, so every poll is silenced below WARN here, and
# Api::V1::BotEventsController writes one info line itself for a poll that
# returned events. Only at info level: at debug nothing is silenced, and at
# warn or above there is nothing to silence.
class QuietBotEventsPoll
  PATH = "/api/v1/bot/events".freeze
  ENV_KEY = "parletto.quiet_bot_events_poll".freeze

  def initialize(app)
    @app = app
  end

  def call(env)
    logger = Rails.logger
    if env["PATH_INFO"] == PATH && env["REQUEST_METHOD"] == "GET" && logger.info? && !logger.debug?
      env[ENV_KEY] = true
      logger.silence(Logger::WARN) { @app.call(env) }
    else
      @app.call(env)
    end
  end
end
