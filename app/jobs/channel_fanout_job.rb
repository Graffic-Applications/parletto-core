# Sends one payload to everyone who can see a channel when there are too
# many of them to do in the request (Channel#broadcast_to_recipients): a
# reaction, a pin or a bookmark change in a public channel of a large
# organization (PCORE-500). The payload is built in the request, so the job
# sends what the request would have.
#
# It waits its turn with the channel's MessageFanoutJobs, so a reaction never
# reaches anyone before the message it is on.
class ChannelFanoutJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  limits_concurrency to: 1, key: ->(channel, *) { channel.id }, group: MessageFanoutJob.name, duration: 5.minutes

  # +as_public+: to the public channel's audience, a channel just made
  # private included (Channel#broadcast_recipients)
  def perform(channel, payload, as_public: nil)
    channel.broadcast_to_recipients_now(payload, as_public: as_public)
  end
end
