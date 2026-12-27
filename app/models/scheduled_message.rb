# "Send later" from the composer. The author's message waits
# here, private to them, until send_at, when SendScheduledMessagesJob posts it
# through MessageCreationService like a live send. Until then it is pending
# and the author can edit its text and time, send it now, or cancel it.
#
# content is the composer's HTML, as it would be posted. sent_at is set once
# it posts (message is the posted message); cancelled_at when the author
# cancels it or loses access to the channel.
#
# One with a thread_root is a reply in that thread (PCORE-804), posted
# through ThreadReplyService like one sent from the thread's composer, also
# to the channel if also_in_channel. It is cancelled unsent if its root is
# deleted first.
class ScheduledMessage < ApplicationRecord
  EXCERPT_LENGTH = SavedMessage::EXCERPT_LENGTH
  # Far enough for any custom time someone would pick in the composer
  MAX_LEAD_TIME = 1.year
  # A browser clock a little behind the server's still schedules one
  CLOCK_SKEW = 1.minute

  belongs_to :user
  belongs_to :channel
  belongs_to :message, optional: true
  belongs_to :thread_root, class_name: "Message", optional: true, inverse_of: :scheduled_replies

  validates :send_at, presence: true
  validate :send_at_in_range, if: -> { new_record? || will_save_change_to_send_at? }
  validate :content_postable, if: -> { new_record? || will_save_change_to_content? }
  validate :thread_root_in_channel, if: -> { new_record? || will_save_change_to_thread_root_id? }

  scope :pending, -> { where(sent_at: nil, cancelled_at: nil) }
  scope :due, -> { pending.where(send_at: ..Time.current) }
  scope :soonest_first, -> { order(:send_at, :id) }

  # Cancels the user's pending ones in these channels, e.g. when they leave
  # them or their organization
  def self.cancel_pending_for(user:, channels:)
    pending.where(user: user, channel: channels).update_all(cancelled_at: Time.current, updated_at: Time.current)
  end

  def pending?
    sent_at.nil? && cancelled_at.nil?
  end

  def reply?
    thread_root_id.present?
  end

  # Whether it shows in the channel: one only in a thread doesn't need the
  # right to post in an announcement channel
  def in_channel_timeline?
    !reply? || also_in_channel?
  end

  # Whether the user can still post it: the channel isn't deleted or
  # archived, they are still in it and in its organization, and it doesn't
  # only let owners post unless they are one (a reply only in its thread is
  # open to every member). A reply's root must not be deleted. A bot's user
  # is in no organization: its bot must be the channel's
  # organization's and not revoked.
  def postable?
    !user.deleted? && !channel.deleted? && channel.archived_at.nil? &&
      (!in_channel_timeline? || channel.postable_by?(user)) &&
      (!reply? || !thread_root.deleted?) &&
      user.channel_memberships.exists?(channel_id: channel_id) &&
      in_channel_organization?
  end

  # Marks it sent unless another run already did, or it was cancelled or
  # moved later meanwhile. True for the one run that should post it.
  def claim!
    claimed = self.class.due.where(id: id).update_all(sent_at: Time.current, updated_at: Time.current) == 1
    reload
    claimed
  end

  def cancel!
    update!(cancelled_at: Time.current)
  end

  # The Scheduled list's fields
  def as_client_json
    {
      id: id,
      channel_id: channel_id,
      organization_id: channel.organization_id,
      thread_root_id: thread_root_id,
      also_in_channel: also_in_channel,
      content: content,
      excerpt: Message.plain_text_for(content).to_s.squish.truncate(EXCERPT_LENGTH),
      send_at: send_at.iso8601
    }
  end

  private

  def in_channel_organization?
    if user.bot?
      Bot.active.exists?(user_id: user_id, organization_id: channel.organization_id)
    else
      user.organization_memberships.exists?(organization_id: channel.organization_id)
    end
  end

  def send_at_in_range
    return if send_at.nil?

    now = Time.current
    if send_at < now - CLOCK_SKEW
      errors.add(:send_at, "must be in the future")
    elsif send_at > now + MAX_LEAD_TIME
      errors.add(:send_at, "must be within a year")
    end
  end

  # A root of this channel's that takes replies
  def thread_root_in_channel
    return unless reply?

    if thread_root.nil? || thread_root.channel_id != channel_id || !thread_root.root? ||
        thread_root.deleted? || thread_root.system?
      errors.add(:thread_root, "can't take replies")
    end
  end

  # The same blank and length rules as posting it now
  def content_postable
    Message.new(content: content.to_s).tap(&:validate).errors.full_messages_for(:content).each do |error|
      errors.add(:base, error)
    end
  end
end
