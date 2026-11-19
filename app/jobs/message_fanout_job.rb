# Tells everyone who can see a new message's channel about it
# (MessageNotificationService#broadcast) when there are too many of them to do
# in the sender's request: a public channel in a large organization goes to
# every member (PCORE-472). The sender has the message from the response;
# the others get it over cable a moment later.
#
# One channel's sends go out one at a time, in the order they were made.
class MessageFanoutJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  limits_concurrency to: 1, key: ->(message, _organization) { message.channel_id }, duration: 5.minutes

  def perform(message, organization)
    # Deleting it already told everyone, so it isn't new to anyone
    return if message.deleted?

    MessageNotificationService.new(message: message, organization: organization).broadcast
  end
end
