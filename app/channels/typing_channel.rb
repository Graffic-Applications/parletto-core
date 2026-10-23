# Relays "is typing" pings between members composing in the same channel,
# DM or thread. Nothing is persisted: clients send `typing` every few seconds
# while their composer has text and `stop` when they send or clear it, and
# receivers expire an indicator that stops getting pings.
#
# Subscribe with { channel_id } for a channel's main composer, or
# { channel_id, thread_root_id } for a thread's reply composer.
class TypingChannel < ApplicationCable::Channel
  # Ignore pings arriving faster than this from one subscription, so a
  # misbehaving client can't flood everyone else's sockets.
  MIN_PING_INTERVAL = 1.second

  def subscribed
    channel = Channel.not_deleted.find_by(id: params[:channel_id])
    return reject unless channel && current_user.channel_memberships.exists?(channel: channel) &&
      current_user.member_of?(channel.organization)

    if params[:thread_root_id].present?
      root = channel.messages.find_by(id: params[:thread_root_id], thread_root_id: nil)
      return reject unless root

      @stream = self.class.thread_stream(root)
    else
      @stream = self.class.channel_stream(channel)
    end

    stream_from @stream
  end

  def typing
    return if @last_ping_at && @last_ping_at > MIN_PING_INTERVAL.ago

    @last_ping_at = Time.current
    broadcast("typing")
  end

  def stop
    @last_ping_at = nil
    broadcast("stopped_typing")
  end

  def self.channel_stream(channel)
    "typing:channel:#{channel.id}"
  end

  def self.thread_stream(root_message)
    "typing:thread:#{root_message.id}"
  end

  private

  def broadcast(type)
    ActionCable.server.broadcast(@stream, {
      type: type,
      user_id: current_user.id,
      user_name: current_user.name
    })
  end
end
