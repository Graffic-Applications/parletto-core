# Solid Cable doesn't write a broadcast when it is made: it queues it for a
# writer thread, which writes a moment later. A short-lived process, such as
# bin/rails parletto:reset_password or bin/rails runner, can exit before the
# write, and the broadcast is lost. For a session that the process signed out,
# that lost broadcast was the disconnect, so a browser tab left open on it kept
# getting new messages over its websocket (PCORE-514).
#
# Waiting for the writer on exit sends them. Puma and bin/jobs live long enough
# anyway, and other adapters publish as they go.
module CableBroadcastFlush
  def self.call(server = ActionCable.server)
    return unless server.config.cable.to_h.stringify_keys["adapter"].to_s == "solid_cable"

    server.pubsub.shutdown
  end
end

at_exit { CableBroadcastFlush.call }
