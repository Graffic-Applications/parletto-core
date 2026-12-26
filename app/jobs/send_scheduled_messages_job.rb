# Posts "Send later" messages that are due, through
# MessageCreationService, so mentions, unread counts, notifications and the
# live broadcast are the same as for a message sent from the composer, and
# created_at is the time it posts. A thread reply goes through
# ThreadReplyService, as from the thread's composer.
#
# Api::V1::ScheduledMessagesController schedules one run per scheduled
# message at its send_at, and another when its time is edited. The recurring
# run (config/recurring.yml, no argument) sweeps every due one, so one still
# posts if its scheduled run was lost. A run whose message was cancelled, or
# moved to a later time, finds it not due and does nothing. Each is claimed
# before it posts, so it posts once.
#
# One whose author can no longer post in the channel, or whose thread's root
# was deleted, is cancelled unsent.
class SendScheduledMessagesJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  def perform(scheduled_message = nil)
    scope = scheduled_message ? ScheduledMessage.due.where(id: scheduled_message.id) : ScheduledMessage.due
    scope.includes(:user, :channel, :thread_root).find_each do |due|
      post(due)
    rescue StandardError => e
      Rails.logger.error "[SendScheduledMessagesJob] Failed to send scheduled message #{due.id}: #{e.message}"
      raise if scheduled_message
    end
  end

  private

  def post(scheduled)
    unless scheduled.postable?
      scheduled.cancel!
      return
    end
    return unless scheduled.claim!

    message, errors = scheduled.reply? ? post_reply(scheduled) : post_message(scheduled)

    if message&.persisted?
      scheduled.update_columns(message_id: message.id)
    else
      # Claimed but not posted: cancel it rather than retry it every minute
      scheduled.update_columns(sent_at: nil, cancelled_at: Time.current)
      Rails.logger.error "[SendScheduledMessagesJob] Scheduled message #{scheduled.id} was not posted: #{errors.to_sentence}"
    end
  end

  def post_message(scheduled)
    message = MessageCreationService.create(
      params: { content: scheduled.content },
      user: scheduled.user,
      channel: scheduled.channel,
      organization: scheduled.channel.organization
    )
    [ message, message.errors.full_messages ]
  end

  def post_reply(scheduled)
    result = ThreadReplyService.create(
      message: Message.new(content: scheduled.content, also_in_channel: scheduled.also_in_channel),
      user: scheduled.user,
      channel: scheduled.channel,
      root_message: scheduled.thread_root,
      organization: scheduled.channel.organization
    )
    [ result.success ? result.message : nil, Array(result.errors.presence || result.error) ]
  end
end
