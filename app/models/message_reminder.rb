# "Remind me about this" on a message (PCORE-217). Private to its user. At
# remind_at, DeliverMessageRemindersJob sends them a "message_reminder" over
# NotificationsChannel and sets delivered_at. Until then it is pending and
# shows under Reminders on the Saved page, where it can be cancelled. A
# bot's reminders (PCORE-372) come back fired as "reminder" events in
# GET /api/v1/bot/events instead.
class MessageReminder < ApplicationRecord
  EXCERPT_LENGTH = SavedMessage::EXCERPT_LENGTH
  # The latest preset is tomorrow at 9 AM; this leaves room for any time zone
  MAX_LEAD_TIME = 7.days
  # A browser clock a little behind the server's still sets a reminder
  CLOCK_SKEW = 1.minute

  belongs_to :user
  belongs_to :message

  validates :remind_at, presence: true
  validate :remind_at_in_range, on: :create

  scope :pending, -> { where(delivered_at: nil) }
  scope :due, -> { pending.where(remind_at: ..Time.current) }
  scope :soonest_first, -> { order(:remind_at, :id) }

  # Whether the user can still read the message: it isn't deleted, nor is its
  # channel, and they are still in the channel and its organization. A bot's
  # user is in no organization (PCORE-372): its unrevoked bot must be the
  # channel organization's.
  def deliverable?
    channel = message.channel
    !message.deleted? && !channel.deleted? &&
      user.channel_memberships.exists?(channel_id: channel.id) &&
      in_organization?(channel.organization_id)
  end

  # Marks it delivered unless another run already did. True for the one run
  # that should send it.
  def claim!
    claimed = self.class.pending.where(id: id).update_all(delivered_at: Time.current, updated_at: Time.current) == 1
    reload
    claimed
  end

  # The Reminders list's fields; the delivery sends the same
  def as_client_json(channel:)
    {
      id: id,
      message_id: message_id,
      channel_id: message.channel_id,
      thread_root_id: message.thread_root_id,
      organization_id: message.channel.organization_id,
      remind_at: remind_at.iso8601,
      channel: channel,
      message: {
        id: message.id,
        excerpt: message.plain_text.to_s.squish.truncate(EXCERPT_LENGTH),
        created_at: message.created_at.iso8601,
        user: { id: message.user.id, name: message.user.name }
      }
    }
  end

  private

  def in_organization?(organization_id)
    if user.bot?
      Bot.active.exists?(user_id: user_id, organization_id: organization_id)
    else
      user.organization_memberships.exists?(organization_id: organization_id)
    end
  end

  def remind_at_in_range
    return if remind_at.nil?

    now = Time.current
    if remind_at < now - CLOCK_SKEW
      errors.add(:remind_at, "must be in the future")
    elsif remind_at > now + MAX_LEAD_TIME
      errors.add(:remind_at, "must be within a week")
    end
  end
end
