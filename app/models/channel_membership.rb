class ChannelMembership < ApplicationRecord
  belongs_to :user
  belongs_to :channel
  # The user's own sidebar section it is listed under
  belongs_to :sidebar_section, optional: true

  validates :user_id, uniqueness: { scope: :channel_id }
  validates :unread_count, presence: true, numericality: { greater_than_or_equal_to: 0 }

  # Per-channel notification level. "mentions" only changes
  # desktop notifications: plain messages still count as unread but do not
  # pop up. "nothing" pops up nothing at all, mentions included, but still
  # counts as unread (threads they follow keep their own notifications).
  # "muted" is the mute: no badge, nothing but direct mentions.
  NOTIFICATION_LEVELS = %w[all mentions nothing muted].freeze
  validates :notification_level, inclusion: { in: NOTIFICATION_LEVELS }

  validate :sidebar_section_is_own

  scope :unmuted, -> { where.not(notification_level: "muted") }
  # Not closed with "Close conversation": listed in the sidebar
  scope :open_conversations, -> { where(closed_at: nil) }

  def muted
    notification_level == "muted"
  end
  alias_method :muted?, :muted

  # Mute and unmute move between "muted" and "all"
  def muted=(value)
    self.notification_level = ActiveModel::Type::Boolean.new.cast(value) ? "muted" : "all"
  end

  # The channel's creator is its first manager (PCORE-980), however they
  # join it: creating it, an import, or coming back after leaving. Never
  # in a DM, which has no managers.
  before_create { self.manager = true if channel && !channel.dm? && channel.created_by_id == user_id }

  # Leaving the channel cancels the messages they scheduled in it
  after_destroy { ScheduledMessage.cancel_pending_for(user: user_id, channels: channel_id) }

  # Joining or leaving, however it happens (join, Add people, a new
  # channel or DM, the default channels of a new member): an open Members
  # list or "@" suggestions of the channel refetch (PCORE-652)
  after_commit :broadcast_channel_members_changed, on: [ :create, :destroy ]

  def broadcast_channel_members_changed
    # Deleting the channel leaves no list to refresh
    return if destroyed_by_association&.active_record == Channel

    MembershipBroadcast.channel_members_changed(channel)
  end

  # Only one of the member's own sections in the channel's organization
  def sidebar_section_is_own
    return if sidebar_section.nil?
    return if sidebar_section.user_id == user_id && sidebar_section.organization_id == channel&.organization_id

    errors.add(:sidebar_section, "is not one of yours")
  end

  # "Close conversation" on a DM, as in Slack (PCORE-827): it leaves this
  # member's sidebar only. They stay in it, and its history and unread
  # count are untouched. A message in it or opening it again reopens it.
  def close!
    return if closed_at

    update!(closed_at: Time.current)
    self.class.broadcast_conversation_closed(user, channel, closed: true)
  end

  # Opened again (the channel page's visit): back in the sidebar
  def reopen!
    return unless closed_at

    update!(closed_at: nil)
    self.class.broadcast_conversation_closed(user, channel, closed: false)
  end

  # A message in +channel+ brings it back to the sidebar of each member who
  # closed it, except the user ids the block returns (those who blocked its
  # author, only looked up when someone closed it). One query when nobody did.
  def self.reopen_closed!(channel)
    user_ids = where(channel: channel).where.not(closed_at: nil).pluck(:user_id)
    user_ids -= yield.to_a if user_ids.any? && block_given?
    return if user_ids.empty?

    where(channel: channel, user_id: user_ids).update_all(closed_at: nil)
    User.where(id: user_ids, bot: false).find_each do |user|
      broadcast_conversation_closed(user, channel, closed: false)
    end
  end

  # The user's other tabs and devices drop or list it at once
  def self.broadcast_conversation_closed(user, channel, closed:)
    return if user.bot?

    NotificationBroadcaster.deliver(user: user, payload: {
      type: "conversation_closed",
      channel_id: channel.id,
      organization_id: channel.organization_id,
      closed: closed
    })
  end

  def mark_as_read!
    update!(
      last_read_at: Time.current,
      unread_count: 0
    )
  end

  # Read up to +message+ (a notification's Mark as read): what came after
  # it from others stays unread, counted as mark_unread_from! counts
  def mark_read_up_to!(message)
    later = channel.messages.not_deleted.written.in_channel_timeline
      .where("messages.id > ?", message.id).where.not(user_id: user_id).count
    return mark_as_read! if later.zero?

    update!(last_read_at: message.created_at, unread_count: [ later, unread_count ].min)
  end

  # "Mark unread" on a message: the read point moves to just
  # before it, and the count is that message plus the later ones from
  # others. Read points are sent to the client to the second, so it goes
  # back to the second before the message for the divider to land on it.
  def mark_unread_from!(message)
    later = channel.messages.not_deleted.written.in_channel_timeline
      .where("messages.id > ?", message.id).where.not(user_id: user_id)
    update!(
      last_read_at: message.created_at.change(usec: 0) - 1.second,
      unread_count: later.count + 1
    )
  end
end
