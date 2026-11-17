# /up for Docker's and Kamal's health checks. Rails' own check only says the
# app booted; on a full disk Parletto booted fine and still couldn't write a
# thing (PCORE-480). So on SQLite it also commits a small write to the primary
# database and answers 503 when that fails, so `docker compose ps` shows
# unhealthy. The result is kept for a few seconds to keep checks cheap.
#
# PostgreSQL (Pro) keeps the boot-only check: a write probe there would turn
# any database outage into failed Kamal deploys, which is a separate decision.
class HealthController < ActionController::Base
  PROBE_TTL = 5 # seconds
  PROBE_KEY = "health_checked_at"

  @mutex = Mutex.new

  class << self
    def writable?
      @mutex.synchronize do
        if @checked_at.nil? || monotonic_now - @checked_at >= PROBE_TTL
          @writable = probe
          @checked_at = monotonic_now
        end
        @writable
      end
    end

    def reset
      @mutex.synchronize { @checked_at = @writable = nil }
    end

    private
      def probe
        return true unless ActiveRecord::Base.connection_db_config.adapter == "sqlite3"

        # ar_internal_metadata is in every database Rails manages, and Rails
        # ignores keys it doesn't know. A rolled-back write never reaches the
        # disk, so commit one.
        ActiveRecord::Base.connection_pool.internal_metadata[PROBE_KEY] = Time.current.iso8601
        true
      rescue StandardError => error
        Rails.logger.error "Health check: the database can't be written (#{error.class}: #{error.message.lines.first&.strip}). " \
          "If the disk is full, `bin/rails parletto:doctor` shows it on its Disk space line."
        false
      end

      def monotonic_now
        Process.clock_gettime(Process::CLOCK_MONOTONIC)
      end
  end

  def show
    if self.class.writable?
      render html: status_page("green")
    else
      render html: status_page("red"), status: :service_unavailable
    end
  end

  private
    def status_page(color)
      %(<!DOCTYPE html><html><body style="background-color: #{color}"></body></html>).html_safe
    end
end
