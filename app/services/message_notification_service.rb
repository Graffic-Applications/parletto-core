class MessageNotificationService
  include MessagesHelper

  # Up to this many recipients the fan-out runs in the sender's request;
  # beyond it, in MessageFanoutJob, so a send in a large organization's
  # public channel doesn't wait on telling everyone
  cattr_accessor :inline_recipient_limit, default: 100

  def self.broadcast(message:, organization:)
    if fan_out_later?(message.channel)
      MessageFanoutJob.perform_later(message, organization)
    else
      new(message: message, organization: organization).broadcast
    end
  end

  # Whether telling everyone about a message in +channel+ goes to
  # MessageFanoutJob: replies, edits and deletions use the same limit
  def self.fan_out_later?(channel)
    channel.broadcast_recipients.count > inline_recipient_limit
  end

  def initialize(message:, organization:)
    @message = message
    @organization = organization
    # nil for an app message, so it's new to everyone
    @sender = message.author
    # Preload channel memberships for this channel to avoid N+1 queries
    @channel_memberships = message.channel.channel_memberships
                                   .where(user_id: organization.organization_memberships.select(:user_id))
                                   .index_by(&:user_id)
    # Preload mentions for this message to avoid N+1 queries
    @mentioned_user_ids = message.mentions.pluck(:user_id).to_set
  end

  # Each batch of recipients gets the message, then its members get their
  # unread counts, so every person still sees the two in that order. The
  # counts are read before anything is sent: Solid Cable's writer thread
  # starts on the first broadcast, and a query after that waits on it. In a
  # DM, nobody who blocked the sender gets anything (UserBlock).
  def broadcast
    return broadcast_system_message if message.system?

    message.channel.broadcast_recipients.where.not(id: message.blocked_recipient_ids.to_a).find_in_batches do |users|
      members = users.select { |user| user.id != sender&.id && channel_memberships.key?(user.id) }
      unread_counts = members.empty? ? {} : User.unread_counts_payloads(members)
      broadcast_message_notifications(users)
      broadcast_unread_counts(members, unread_counts)
    end
  end

  private

  attr_reader :message, :organization, :sender, :channel_memberships, :mentioned_user_ids

  def broadcast_message_notifications(users)
    users.each do |user|
      if user.id == sender&.id
        broadcast_own_message(user)
      else
        next if should_skip_notification?(user)

        broadcast_notification_for_user(user)
      end
    end
  end

  # A system line ("Bo joined #General") goes to everyone, the joiner too,
  # as its own type: the client appends it to the open channel but counts
  # no unread, shows no desktop notification and sends no unread_counts
  def broadcast_system_message
    payload = { type: "system_message", **message_fields.except(:message_html), message: present_for(nil) }
    message.channel.broadcast_recipients.find_in_batches do |users|
      users.each { |user| NotificationBroadcaster.deliver(user: user, payload: payload) }
    end
  end

  def broadcast_own_message(user)
    NotificationBroadcaster.deliver(user: user, payload: {
      type: "own_message",
      **message_fields,
      message: message_json(user)
    })
  end

  def broadcast_notification_for_user(user)
    is_mentioned = mentioned_user_ids.include?(user.id)
    notification_type = is_mentioned ? "mention" : "new_message"

    NotificationBroadcaster.deliver(user: user, payload: {
      type: notification_type,
      **message_fields,
      **NotificationPreview.fields_for(user),
      message_id: message.id,
      is_mention: is_mentioned,
      # The recipient's level for the channel: with "mentions"
      # the client skips the desktop notification for a plain message
      notification_level: channel_memberships[user.id]&.notification_level || "all",
      message: message_json(user)
    })
  end

  # The same for every recipient, so worked out once
  def message_fields
    @message_fields ||= {
      organization_id: organization.id,
      channel_id: message.channel.id,
      channel_name: message.channel.name,
      channel_kind: message.channel.kind,
      message_preview: message.plain_text.truncate(50),
      sender_name: message.author_name,
      timestamp: message.created_at.iso8601,
      message_html: render_message
    }.tap do |fields|
      # The phone's DMs tab shows it under the DM's name (PCORE-880)
      fields[:last_message] = LastMessagePreview.for_message(message) if message.channel.dm?
    end
  end

  def should_skip_notification?(user)
    is_mentioned = mentioned_user_ids.include?(user.id)
    membership = channel_memberships[user.id]
    is_muted = membership&.muted || false

    # Skip notification if muted and not mentioned (mentions bypass mute)
    is_muted && !is_mentioned
  end

  # Only the channel's members: the message changes no one else's numbers,
  # so a public channel's previewers get no unread_counts for it. A batch's
  # payloads come from one set of queries.
  def broadcast_unread_counts(members, payloads)
    members.each { |user| NotificationBroadcaster.deliver(user: user, payload: payloads.fetch(user.id)) }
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

  # Per recipient: a forwarded card shows only to those who can read the
  # original, a poll carries the viewer's vote and a bot gets its own fields.
  # Without any of those the JSON is the same for every person but their
  # thread bell, so it is built once rather than once per member.
  def message_json(user)
    return present_for(user) if user.bot? || message.forward? || message.poll

    @shared_json ||= present_for(nil)
    return @shared_json unless message.thread_root_id.nil?

    @shared_json.merge(thread_participation_muted: thread_mutes[user.id])
  end

  # With the sender's photo_url, as the REST JSON has it: it is the same
  # URL for every recipient, so the shared payload still builds once
  def present_for(user)
    MessagePresenter.present(message, organization: organization, viewer: user,
      include_deleted: false, include_reactions: false,
      **thread_mute_options(user))
  end

  # Each recipient's thread bell: the sender and anyone
  # mentioned already follow a new root
  def thread_mute_options(user)
    return {} if user.nil? || user.bot? || !message.thread_root_id.nil?

    { thread_mutes: thread_mutes.key?(user.id) ? { message.id => thread_mutes[user.id] } : {} }
  end

  def thread_mutes
    @thread_mutes ||= ThreadParticipation.where(root_message_id: message.id).pluck(:user_id, :muted).to_h
  end
end
