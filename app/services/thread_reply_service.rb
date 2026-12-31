class ThreadReplyService
  def self.create(message:, user:, channel:, root_message:, organization:)
    new(
      message: message,
      user: user,
      channel: channel,
      root_message: root_message,
      organization: organization
    ).create
  end

  def initialize(message:, user:, channel:, root_message:, organization:)
    @message = message
    @user = user
    @channel = channel
    @root_message = root_message
    @organization = organization
  end

  def create
    @message.user = @user
    @message.channel = @channel
    @message.thread_root = @root_message

    unless @user.channel_memberships.exists?(channel: @channel)
      return Result.new(success: false, error: "No access")
    end

    # A revoked bot's DM takes no replies either
    return Result.new(success: false, error: Channel::READ_ONLY_ERROR) if @channel.read_only?
    # Nor does any other archived channel
    return Result.new(success: false, error: Channel::ARCHIVED_ERROR) if @channel.archived?

    # Announcement channels: anyone replies in a thread, but only
    # someone who can post in the channel also sends it there
    if @message.also_in_channel? && !@channel.postable_by?(@user)
      return Result.new(success: false, error: Channel::ONLY_OWNERS_CAN_POST_ERROR)
    end

    if @message.save
      # Mentions within thread reply
      MentionParserService.parse_and_create(
        message: @message,
        organization: @organization,
        sender_user: @user
      )
      # The unread callbacks ran before the mentions existed
      @message.count_mentions_past_mute!
      # Replying, or being mentioned in the reply, follows a thread they
      # unfollowed again (PCORE-858), before who it notifies is worked out
      ThreadParticipation.follow_again(@root_message.id, mentioned_user_ids | [ @user.id ])
      LinkPreviewJob.enqueue_for(@message)
      OutgoingWebhookJob.enqueue_for(@message)
      WebPushJob.enqueue_for(@message)

      # Ensure participation for sender (notifications ON by default when replying)
      # When replying, automatically subscribe (set muted=false) even if participation already exists
      sender_participation = ThreadParticipation.find_or_create_by!(user: @user, root_message: @root_message) do |tp|
        tp.muted = false
      end
      # Always ensure notifications are ON when replying (unmute if previously muted)
      sender_participation.update!(muted: false) if sender_participation.muted

      # Ensure participation for root author (create if doesn't exist, but don't force unmute).
      # One created now missed UnreadTracker, so it counts this reply itself,
      # as the channel badge does, unless the root author wrote it
      ThreadParticipation.find_or_create_by!(user: @root_message.user, root_message: @root_message) do |tp|
        tp.muted = false
        tp.unread_count = @message.author == @root_message.user ? 0 : 1
      end

      # Unread counts are automatically handled by Message model callbacks via UnreadTracker concern
      record_participations

      # To many people, from MessageFanoutJob (PCORE-497)
      if MessageNotificationService.fan_out_later?(@channel)
        MessageFanoutJob.perform_later(@message, @organization, "thread_reply")
      else
        broadcast
      end

      Result.new(success: true, message: @message)
    else
      Result.new(success: false, errors: @message.errors.full_messages)
    end
  end

  # Tells the thread's participants and the channel's members about a reply,
  # and the channel about one also sent there: in the request, or from
  # MessageFanoutJob for a large audience
  def self.broadcast(message:, organization:)
    new(message: message, user: message.user, channel: message.channel, root_message: message.thread_root,
      organization: organization).broadcast
  end

  def broadcast
    broadcast_thread_reply
    broadcast_to_channel_timeline if @message.also_in_channel?
  end

  private

  # What the reply changes for the thread's people, in the request, so the
  # next reply's UnreadTracker finds it however late the broadcast goes out.
  # A fixed number of queries however many members the channel has.
  #
  # - A member this reply mentions for the first time follows the thread
  #   from now on. MentionParserService made the participation of one it
  #   @names; one mentioned by @channel, @here, a group or a keyword gets
  #   theirs here. It counts this reply: UnreadTracker ran before it existed.
  # - Every other member of the channel without one gets a participation too:
  #   it counts their unread replies and holds the bell. It counts this reply
  #   for the same reason.
  # - A reply only in its thread leaves the channel unread, as in Slack: the
  #   thread's own count and the sidebar's Threads item show it. Only a reply
  #   that mentions them counts on the channel badge of those it notifies, as
  #   a mention in the channel does. A reply also sent to the channel was
  #   counted there already (UnreadTracker).
  def record_participations
    existing = ThreadParticipation.where(root_message_id: @root_message.id).pluck(:user_id, :muted).to_h
    mentioned = mentioned_user_ids.intersection(participant_recipient_ids) - [ @message.user_id ]
    members = channel_member_ids.intersection(recipient_ids)
    missing = (mentioned | members) - existing.keys
    if missing.any?
      ThreadParticipation.insert_all(missing.map { |user_id|
        { user_id: user_id, root_message_id: @root_message.id, unread_count: 1, muted: false }
      })
    end

    return if @message.also_in_channel? || mentioned.empty?

    badge_ids = mentioned.select { |user_id| !existing[user_id] && followers.audience.include?(user_id) }
    ChannelMembership.where(channel: @channel, user_id: badge_ids).update_all("unread_count = unread_count + 1") if badge_ids.any?
  end

  # Participants who have since left a private channel or DM (or the
  # organization) get nothing. A channel member who has no participation
  # (one who joined after the reply, when this runs in MessageFanoutJob)
  # gets nothing either. Each batch's unread counts are read before it is
  # sent: a query after the first broadcast waits on Solid Cable's writer.
  def broadcast_thread_reply
    replies_count = @root_message.replies.not_deleted.count
    # The faces before the root's "N replies"
    repliers = Message.thread_repliers_of([ @root_message.id ]).fetch(@root_message.id, [])

    ThreadParticipation.where(root_message_id: @root_message.id).includes(:user).find_in_batches do |batch|
      batch = batch.select { |participation| participant_recipient_ids.include?(participation.user_id) }
      on_badge = batch.select { |participation| on_channel_badge?(participation) }.map(&:user)
      unread_counts = on_badge.empty? ? {} : User.unread_counts_payloads(on_badge)
      batch.each { |participation| deliver_thread_reply(participation, replies_count, repliers, unread_counts) }
    end
  end

  # One participant's events for the reply, in order
  def deliver_thread_reply(participation, replies_count, repliers, unread_counts)
    user = participation.user
    fields = {
      organization_id: @organization.id,
      channel_id: @channel.id,
      root_message_id: @root_message.id,
      message_preview: @message.plain_text.truncate(50),
      sender_name: @message.user.shown_name,
      timestamp: @message.created_at.iso8601,
      message_html: render_message(@message),
      replies_count: replies_count,
      repliers: repliers
    }

    if user.id == @message.user_id
      # Don't send thread_unread_counts for sender (their unread count is always 0)
      # The badge should not appear for the sender
      return NotificationBroadcaster.deliver(user: user, payload: { type: "own_thread_reply", **fields })
    end

    # Mentions bypass mute
    is_mentioned = mentioned_user_ids.include?(user.id)
    notified = followers.audience.include?(user.id)
    if notified && (!participation.muted || is_mentioned)
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "thread_reply",
        **fields,
        **NotificationPreview.fields_for(user),
        channel_name: @channel.name,
        channel_kind: @channel.kind,
        # A reply that mentions them gets a desktop notification of its
        # own, tagged by the message like its Web Push (WebPushJob)
        message_id: @message.id,
        is_mention: is_mentioned
      })
    elsif notified || (channel_member_ids.include?(user.id) && recipient_ids.include?(user.id))
      # Muted and not mentioned, or a channel member the reply doesn't
      # notify: no notification, only the count update, so an open thread
      # panel still fetches the reply and the channel shows its thread link.
      # "own_thread_reply" triggers updateThreadCount, which creates or
      # updates the button.
      NotificationBroadcaster.deliver(user: user, payload: { type: "own_thread_reply", **fields, channel_name: @channel.name })
      # Nothing more for one who muted the thread
      return if notified
    else
      return
    end

    # Send updated unread count for this thread, for the parent's
    # "M new": only to those who follow it (wrote in it or are mentioned
    # in it, as on the Threads page), PCORE-481
    if followers.ids.include?(user.id)
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "thread_unread_counts",
        root_message_id: @root_message.id,
        unread_count: participation.unread_count,
        channel_id: @channel.id,
        replies_count: replies_count
      })
    end

    NotificationBroadcaster.deliver(user: user, payload: unread_counts.fetch(user.id)) if unread_counts.key?(user.id)
  end

  # Whether the reply counted on this participant's channel badge
  # (record_participations)
  def on_channel_badge?(participation)
    user_id = participation.user_id
    !@message.also_in_channel? && user_id != @message.user_id && mentioned_user_ids.include?(user_id) &&
      !participation.muted && followers.audience.include?(user_id) && channel_member_ids.include?(user_id)
  end

  # "Also send to #channel": open channel timelines append the
  # reply. It is "channel_reply" rather than "new_message" so nobody gets a
  # second desktop notification on top of the thread_reply one. The channel's
  # unread count (bumped once by UnreadTracker) goes to its members: a public
  # channel's previewers have no badge for it. Each batch gets the reply,
  # then its members their counts (MessageNotificationService#broadcast).
  def broadcast_to_channel_timeline
    @channel.broadcast_recipients.where.not(id: @message.blocked_recipient_ids.to_a).find_in_batches do |users|
      members = users.select { |user| user.id != @message.user_id && channel_member_ids.include?(user.id) }
      unread_counts = members.empty? ? {} : User.unread_counts_payloads(members)
      users.each do |user|
        NotificationBroadcaster.deliver(user: user, payload: {
          type: "channel_reply",
          organization_id: @organization.id,
          channel_id: @channel.id,
          root_message_id: @root_message.id,
          message: channel_message_json(user)
        })
      end
      members.each { |user| NotificationBroadcaster.deliver(user: user, payload: unread_counts.fetch(user.id)) }
    end
  end

  # As MessageNotificationService#message_json: the same for everyone
  # unless it is a forward or a poll, or goes to a bot
  def channel_message_json(user)
    return present_for(user) if user.bot? || @message.forward? || @message.poll

    @shared_json ||= present_for(nil)
  end

  def present_for(user)
    MessagePresenter.present(@message, organization: @organization, viewer: user,
      include_deleted: false, include_reactions: false)
  end

  def mentioned_user_ids
    @mentioned_user_ids ||= @message.mentions.pluck(:user_id).to_set
  end

  # Those the channel broadcasts to, but in a DM nobody who blocked the
  # sender (UserBlock): they get no participation, count or event
  def recipient_ids
    @recipient_ids ||= @channel.broadcast_recipients.pluck(:id).to_set - @message.blocked_recipient_ids
  end

  # A bot's user is in no organization, so the channel's bots are added for
  # participants only: their badge counts a reply in their thread as a
  # member's does. A revoked bot has left its channels.
  def participant_recipient_ids
    @participant_recipient_ids ||= recipient_ids | @channel.users.where(bot: true).pluck(:id)
  end

  def channel_member_ids
    @channel_member_ids ||= @channel.channel_memberships.pluck(:user_id).to_set
  end

  # Who follows the thread as of this reply, its mentions included: the
  # threads on their Threads page, whose parent shows "M new". Its
  # audience, those of them the reply notifies, gets "thread_reply", as
  # Web Push does; a participation row alone, like the one every channel
  # member gets for the badge, leaves a member to the count-only update.
  def followers
    @followers ||= ThreadParticipants.followers(@message)
  end

  def render_message(message)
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

  # Simple result object for service responses
  class Result
    attr_reader :success, :message, :errors, :error

    def initialize(success:, message: nil, errors: nil, error: nil)
      @success = success
      @message = message
      @errors = errors
      @error = error
    end
  end
end
