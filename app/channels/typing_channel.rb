# Relays "is typing" pings between members composing in the same channel,
# DM or thread. Nothing is persisted: clients send `typing` every few seconds
# while their composer has text and `stop` when they send or clear it, and
# receivers expire an indicator that stops getting pings.
#
# Subscribe with { channel_id } for a channel's main composer, or
# { channel_id, thread_root_id } for a thread's reply composer.
#
# Membership is checked again on every ping relayed or sent, so someone
# removed from the organization or who leaves the channel stops hearing the
# others at once, even on a subscription opened before the removal.
class TypingChannel < ApplicationCable::Channel
  # Ignore pings arriving faster than this from one subscription, so a
  # misbehaving client can't flood everyone else's sockets.
  MIN_PING_INTERVAL = 1.second

  def subscribed
    channel = Channel.not_deleted.find_by(id: params[:channel_id])
    return reject unless channel

    @channel_id = channel.id
    return reject unless member?

    if params[:thread_root_id].present?
      root = channel.messages.find_by(id: params[:thread_root_id], thread_root_id: nil)
      return reject unless root

      @stream = self.class.thread_stream(root)
    else
      @stream = self.class.channel_stream(channel)
    end

    stream_from @stream, ->(message) { relay(message) }, coder: ActiveSupport::JSON
  end

  # Leaving mid-typing (switching channels, closing the tab, losing the
  # connection) clears the indicator at once. Clients don't send a `stop`
  # before unsubscribing: the server may run the two commands in either order,
  # and a `stop` run second finds no subscription.
  def unsubscribed
    stop if @last_ping_at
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

  # Still in the channel, and still in its organization (leaving an
  # organization keeps the channel memberships)
  def member?
    current_user.channel_memberships
      .joins(:channel)
      .merge(Channel.not_deleted)
      .where(channel_id: @channel_id)
      .where(channels: { organization_id: current_user.organization_memberships.select(:organization_id) })
      .exists?
  end

  # Passes a ping on to this subscriber, or stops the stream for good once
  # they are no longer a member
  def relay(message)
    if member?
      transmit(message)
    else
      stop_all_streams
    end
  end

  def broadcast(type)
    return stop_all_streams unless member?

    ActionCable.server.broadcast(@stream, {
      type: type,
      user_id: current_user.id,
      user_name: current_user.shown_name
    })
  end
end
