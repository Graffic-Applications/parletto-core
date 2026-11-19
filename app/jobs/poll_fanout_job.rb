# Sends a poll's live counts to its channel's members when there are too
# many of them to do in the request (PollBroadcastService.broadcast): a vote
# in a large channel (PCORE-501). Each member's payload carries their own
# choice, so it is built here, from the poll as it is when the job runs.
#
# It waits its turn with the channel's MessageFanoutJobs, so a vote never
# reaches anyone before the poll's message.
class PollFanoutJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  limits_concurrency to: 1, key: ->(poll) { poll.message.channel_id }, group: MessageFanoutJob.name, duration: 5.minutes

  def perform(poll)
    PollBroadcastService.broadcast_now(poll)
  end
end
