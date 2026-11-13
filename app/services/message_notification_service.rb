class MessageNotificationService
  include MessagesHelper

  def self.broadcast(message:, organization:)
    new(message: message, organization: organization).broadcast
  end

  def initialize(message:, organization:)
    @message = message
    @organization = organization
    # nil for an app message (PCORE-229), so it's new to everyone
    @sender = message.author
    # Preload channel memberships for this channel to avoid N+1 queries
    @channel_memberships = message.channel.channel_memberships
                                   .where(user_id: organization.user_ids)
                                   .index_by(&:user_id)
    # Preload mentions for this message to avoid N+1 queries
    @mentioned_user_ids = message.mentions.pluck(:user_id).to_set
  end

  def broadcast
    broadcast_message_notifications
    broadcast_unread_counts
  end

  private

  attr_reader :message, :organization, :sender, :channel_memberships, :mentioned_user_ids

  def broadcast_message_notifications
    message.channel.broadcast_recipients.find_each do |user|
      if user.id == sender&.id
        broadcast_own_message(user)
      else
        next if should_skip_notification?(user)

        broadcast_notification_for_user(user)
      end
    end
  end

  def broadcast_own_message(user)
    NotificationBroadcaster.deliver(user: user, payload: {
      type: "own_message",
      organization_id: organization.id,
      channel_id: message.channel.id,
      channel_name: message.channel.name,
      channel_kind: message.channel.kind,
      message_preview: message.plain_text.truncate(50),
      sender_name: message.author_name,
      timestamp: message.created_at.iso8601,
      message_html: render_message,
      message: message_json(user)
    })
  end

  def broadcast_notification_for_user(user)
    is_mentioned = mentioned_user_ids.include?(user.id)
    notification_type = is_mentioned ? "mention" : "new_message"

    NotificationBroadcaster.deliver(user: user, payload: {
      type: notification_type,
      organization_id: organization.id,
      channel_id: message.channel.id,
      channel_name: message.channel.name,
      channel_kind: message.channel.kind,
      message_preview: message.plain_text.truncate(50),
      sender_name: message.author_name,
      timestamp: message.created_at.iso8601,
      message_html: render_message,
      is_mention: is_mentioned,
      # The recipient's level for the channel (PCORE-228): with "mentions"
      # the client skips the desktop notification for a plain message
      notification_level: channel_memberships[user.id]&.notification_level || "all",
      message: message_json(user)
    })
  end

  def should_skip_notification?(user)
    is_mentioned = mentioned_user_ids.include?(user.id)
    membership = channel_memberships[user.id]
    is_muted = membership&.muted || false

    # Skip notification if muted and not mentioned (mentions bypass mute)
    is_muted && !is_mentioned
  end

  def broadcast_unread_counts
    message.channel.broadcast_recipients.where.not(id: sender&.id).find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "unread_counts",
        counts: user.unread_counts_for_channels,
        organization_counts: user.unread_counts_for_organizations
      })
    end
  end

  def render_message
    # NOTE: Since we're using React for message rendering, we don't need server-rendered HTML
    # The JavaScript notification strategies will handle rendering via React components
    # Return empty string as fallback for backward compatibility
    ""
  end

  def ensure_timezone_set
    # If Time.zone is not set (e.g., in background jobs), default to UTC
    # In normal request flow, Time.zone is set by ApplicationController#set_time_zone
    Time.zone ||= "UTC"
  end

  # Per recipient: a forwarded card shows only to those who can read the original
  def message_json(user)
    MessagePresenter.present(message, organization: organization, viewer: user,
      include_deleted: false, include_reactions: false, include_photo_url: false,
      **thread_mute_options(user))
  end

  # Each recipient's thread bell (PCORE-416): the sender and anyone
  # mentioned already follow a new root
  def thread_mute_options(user)
    return {} if user.bot? || !message.thread_root_id.nil?

    @thread_mutes ||= ThreadParticipation.where(root_message_id: message.id).pluck(:user_id, :muted).to_h
    { thread_mutes: @thread_mutes.key?(user.id) ? { message.id => @thread_mutes[user.id] } : {} }
  end
end
