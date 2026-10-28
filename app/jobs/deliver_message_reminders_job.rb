# Delivers "Remind me about this" reminders (PCORE-217) that are due: the
# user gets a "message_reminder" over NotificationsChannel, which the app
# shows as a toast and, when they allowed it, a browser notification.
#
# Api::V1::MessageRemindersController#create schedules one run per reminder
# at its remind_at. The recurring run (config/recurring.yml, no argument)
# sweeps every due reminder, so one still arrives if its scheduled run was
# lost. Each reminder is claimed before it is sent, so it is sent once.
#
# A reminder for a message that was deleted, or that the user can no longer
# read, is dropped without being sent.
class DeliverMessageRemindersJob < ApplicationJob
  include ChannelSummaries

  queue_as :default

  discard_on ActiveJob::DeserializationError

  def perform(reminder = nil)
    reminders = reminder ? MessageReminder.due.where(id: reminder.id) : MessageReminder.due
    reminders.includes(:user, message: [ :user, :channel ]).find_each do |due|
      deliver(due)
    rescue StandardError => e
      Rails.logger.error "[DeliverMessageRemindersJob] Failed to deliver reminder #{due.id}: #{e.message}"
      raise if reminder
    end
  end

  private

  def deliver(reminder)
    unless reminder.deliverable?
      reminder.destroy!
      return
    end
    return unless reminder.claim!

    channel = reminder.message.channel
    NotificationBroadcaster.deliver(user: reminder.user, payload: {
      type: "message_reminder",
      reminder: reminder.as_client_json(channel: channel_summary(channel, viewer: reminder.user))
    })
  end
end
