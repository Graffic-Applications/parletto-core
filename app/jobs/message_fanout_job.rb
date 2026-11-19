# Tells everyone who can see a message's channel about it when there are too
# many of them to do in the request (more than
# MessageNotificationService.inline_recipient_limit): a public channel in a
# large organization goes to every member (PCORE-472). The person who acted
# has the result from the response; the others get it over cable a moment
# later. +event+ is what happened to the message:
#
# - "created": a new message (MessageNotificationService#broadcast)
# - "thread_reply": a reply, and the channel's copy of one also sent there
#   (ThreadReplyService#broadcast, PCORE-497)
# - "edited": MessageEditService.broadcast
# - "deleted": MessageDeletionService.broadcast, then the unread counts
#   UnreadRetraction#targets names
#
# One channel's fan-outs go out one at a time, in the order they were made,
# so a message's edit or deletion never reaches anyone before the message.
class MessageFanoutJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  limits_concurrency to: 1, key: ->(message, *) { message.channel_id }, duration: 5.minutes

  def perform(message, organization, event = "created", unread_targets = nil)
    # Deleting it already told everyone, so it isn't new or changed to anyone
    return if message.deleted? && event != "deleted"

    case event
    when "created" then MessageNotificationService.new(message: message, organization: organization).broadcast
    when "thread_reply" then ThreadReplyService.broadcast(message: message, organization: organization)
    when "edited" then MessageEditService.broadcast(message)
    when "deleted"
      MessageDeletionService.broadcast(message)
      UnreadRetraction.broadcast(**unread_targets.symbolize_keys)
    end
  end
end
