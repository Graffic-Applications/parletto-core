# Solid Cable writes broadcasts from a writer thread. When a write fails (on
# SQLite, a full disk), it drops that batch and hands the error to Rails.error,
# which nothing here logs. Open pages then never showed the messages posted in
# the meantime, not even once writes worked again, and the log said nothing
# (PCORE-549).
#
# Now the first failure of a streak is logged on one line. When a write
# succeeds again, this process's cable connections are closed: browsers and
# the apps reconnect, and their reconnect catch-up (docs/mobile.md) fetches
# what they missed. Connections live in the web process; a bin/jobs process
# that broadcasts has none, and only logs.
module CableBroadcastRecovery
  # Only Solid Cable's one writer thread per process changes it
  mattr_accessor :failing, default: false

  def self.failed(error)
    return if failing

    self.failing = true
    Rails.logger.error "Live updates could not be written (#{error.class}: #{error.message}); open pages " \
      "will catch up once writes work again. If the disk is full, `bin/rails parletto:doctor` shows it " \
      "on its Disk space line."
  end

  def self.recovered(server = ActionCable.server)
    return unless failing

    self.failing = false
    connections = server.connections
    Rails.logger.warn "Live updates are written again; reconnecting #{connections.size} open connections so they catch up"
    connections.each do |connection|
      connection.close(reason: ActionCable::INTERNAL[:disconnect_reasons][:server_restart])
    end
  end

  module Writes
    def broadcast_batch(...)
      begin
        result = super
      rescue StandardError => e
        CableBroadcastRecovery.failed(e)
        raise
      end
      CableBroadcastRecovery.recovered
      result
    end
  end
end

Rails.application.config.to_prepare do
  SolidCable::Message.singleton_class.prepend CableBroadcastRecovery::Writes
end
