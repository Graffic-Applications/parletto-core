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
      broadcast_thread_reply
      broadcast_to_channel_timeline if @message.also_in_channel?

      Result.new(success: true, message: @message)
    else
      Result.new(success: false, errors: @message.errors.full_messages)
    end
  end

  private

  def broadcast_thread_reply
    root_id = @root_message.id
    reply_html = render_message(@message)

    # Reload root message to get updated replies_count from counter_cache
    @root_message.reload

    # Debug logging to understand the count discrepancy
    counter_cache_count = @root_message.replies_count
    all_replies_count = @root_message.replies.count
    not_deleted_replies_count = @root_message.replies.not_deleted.count
    all_replies_ids = @root_message.replies.pluck(:id)
    root_message_id = @root_message.id
    new_reply_id = @message.id

    # Check if root message is somehow included in replies
    root_included = all_replies_ids.include?(root_message_id)

    # Also check the SQL query being generated
    replies_sql = @root_message.replies.to_sql

    Rails.logger.info "[ThreadReplyService] Reply count calculation for root_message_id=#{root_id}, new_reply_id=#{new_reply_id}:"
    Rails.logger.info "  - counter_cache (replies_count column): #{counter_cache_count}"
    Rails.logger.info "  - all_replies.count: #{all_replies_count}"
    Rails.logger.info "  - not_deleted_replies.count: #{not_deleted_replies_count}"
    Rails.logger.info "  - root_message.id: #{root_message_id}"
    Rails.logger.info "  - new_reply.id: #{new_reply_id}"
    Rails.logger.info "  - new_reply.thread_root_id: #{@message.thread_root_id}"
    Rails.logger.info "  - all_reply_ids: #{all_replies_ids.inspect}"
    Rails.logger.info "  - root_message included in replies? #{root_included}"
    Rails.logger.info "  - replies SQL: #{replies_sql}"

    # Use the actual count from the database to ensure accuracy
    # The counter_cache should be accurate, but we'll verify by counting non-deleted replies
    actual_replies_count = not_deleted_replies_count
    # Use the counter_cache value, but if there's a discrepancy, use the actual count
    # This handles edge cases where counter_cache might be slightly out of sync
    updated_replies_count = actual_replies_count

    Rails.logger.info "  - final updated_replies_count being sent: #{updated_replies_count}"

    # Track which users we've already notified to avoid duplicates
    notified_user_ids = []
    mentioned_user_ids = @message.mentions.pluck(:user_id).to_set

    # Participants who have since left a private channel or DM (or the organization) get nothing
    recipient_ids = @message.channel.broadcast_recipients.pluck(:id).to_set
    # A bot's user is in no organization, so the channel's bots
    # are added for participants only: their badge counts a reply in their
    # thread as a member's does. A revoked bot has left its
    # channels.
    participant_recipient_ids = recipient_ids | @message.channel.users.where(bot: true).pluck(:id)

    # Who follows the thread as of this reply, its mentions included: the
    # threads on their Threads page, whose parent shows "M new". Its
    # audience, those of them the reply notifies, gets "thread_reply", as
    # Web Push does; a participation row alone, like the one every channel
    # member gets below for the badge, leaves a member to the count-only
    # update.
    followers = ThreadParticipants.followers(@message)
    follower_ids = followers.ids
    audience_ids = followers.audience

    # A member this reply mentions for the first time follows the thread
    # from now on. MentionParserService made the participation of one it
    # @names; one mentioned by @channel, @here, a group or a keyword gets
    # theirs here, before the loop below, so it reaches them as it does on
    # later replies. It counts this reply: UnreadTracker ran before it existed
    new_ids = mentioned_user_ids.intersection(participant_recipient_ids) - [ @message.user_id ] -
      ThreadParticipation.where(root_message_id: root_id, user_id: mentioned_user_ids.to_a).pluck(:user_id)
    new_ids.each do |user_id|
      ThreadParticipation.create!(user_id: user_id, root_message: @root_message, unread_count: 1, muted: false)
    end

    # Notify each participant; sender gets own type
    ThreadParticipation.where(root_message_id: root_id).includes(:user).find_each do |tp|
      next unless participant_recipient_ids.include?(tp.user_id)
      next unless tp.user_id == @message.user_id || audience_ids.include?(tp.user_id)

      notified_user_ids << tp.user_id

      if tp.user_id == @message.user_id
        NotificationBroadcaster.deliver(user: tp.user, payload: {
          type: "own_thread_reply",
          organization_id: @organization.id,
          channel_id: @message.channel.id,
          root_message_id: root_id,
          message_preview: @message.plain_text.truncate(50),
          sender_name: @message.user.name,
          timestamp: @message.created_at.iso8601,
          message_html: reply_html,
          replies_count: updated_replies_count
        })

        # Don't send thread_unread_counts for sender (their unread count is always 0)
        # The badge should not appear for the sender
      else
        # Check if user is mentioned in the reply (mentions bypass mute)
        is_mentioned = @message.mentions.exists?(user: tp.user)

        # Check if thread is muted for this user (mentions bypass mute)
        is_muted = tp.muted || false

        # Muted and not mentioned: no notification, only the count update
        # every channel member gets, so an open thread panel still fetches
        # the reply
        if is_muted && !is_mentioned
          NotificationBroadcaster.deliver(user: tp.user, payload: {
            type: "own_thread_reply",
            organization_id: @organization.id,
            channel_id: @message.channel.id,
            channel_name: @message.channel.name,
            root_message_id: root_id,
            message_preview: @message.plain_text.truncate(50),
            sender_name: @message.user.name,
            timestamp: @message.created_at.iso8601,
            message_html: reply_html,
            replies_count: updated_replies_count
          })
          next
        end

        NotificationBroadcaster.deliver(user: tp.user, payload: {
          type: "thread_reply",
          organization_id: @organization.id,
          channel_id: @message.channel.id,
          channel_name: @message.channel.name,
          channel_kind: @message.channel.kind,
          root_message_id: root_id,
          # A reply that mentions them gets a desktop notification of its
          # own, tagged by the message like its Web Push (WebPushJob)
          message_id: @message.id,
          is_mention: is_mentioned,
          message_preview: @message.plain_text.truncate(50),
          sender_name: @message.user.name,
          timestamp: @message.created_at.iso8601,
          message_html: reply_html,
          replies_count: updated_replies_count
        })

        # Send updated unread count for this thread, for the parent's
        # "M new": only to those who follow it (wrote in it or are mentioned
        # in it, as on the Threads page)
        if follower_ids.include?(tp.user_id)
          NotificationBroadcaster.deliver(user: tp.user, payload: {
            type: "thread_unread_counts",
            root_message_id: root_id,
            unread_count: tp.reload.unread_count,
            channel_id: @message.channel.id,
            replies_count: updated_replies_count
          })
        end

        # A reply only in its thread leaves the channel unread, as in Slack:
        # the thread's own count and the sidebar's Threads item show it.
        # Only a reply that mentions them counts on the channel badge, as a
        # mention in the channel does. A reply also sent to the channel was
        # counted there already (UnreadTracker)
        if is_mentioned && !is_muted && !@message.also_in_channel?
          channel_membership = tp.user.channel_memberships.find_by(channel: @message.channel)
          if channel_membership
            channel_membership.increment!(:unread_count)
            # Send updated channel unread counts
            NotificationBroadcaster.deliver(user: tp.user, payload: tp.user.unread_counts_payload)
          end
        end
      end
    end

    # Notify all channel members about thread count updates so they see the "View Thread" link appear/update
    # This ensures everyone viewing the channel sees the thread link appear when the first reply is made
    # and sees it update when subsequent replies are made
    @message.channel.channel_memberships.includes(:user).find_each do |membership|
      # Skip if we already notified this user (they're a participant)
      next if notified_user_ids.include?(membership.user_id)
      next unless recipient_ids.include?(membership.user_id)

      # Create ThreadParticipation for non-participants: it counts their unread
      # replies and holds the bell. The unread count callback already ran, but it
      # only increments for existing participants, so a new one counts this reply
      participation = ThreadParticipation.find_or_create_by!(user: membership.user, root_message: @root_message) do |tp|
        tp.unread_count = membership.user_id == @message.user_id ? 0 : 1
        tp.muted = false
      end

      # Notify all channel members about the thread count update
      # Use "own_thread_reply" type so it triggers updateThreadCount which creates/updates the button.
      # One in the reply's audience without a participation yet, such as a
      # member the root mentions on its first reply, gets "thread_reply",
      # which also updates the count and shows a browser notification
      notified = membership.user_id != @message.user_id && audience_ids.include?(membership.user_id)
      NotificationBroadcaster.deliver(user: membership.user, payload: {
        type: notified ? "thread_reply" : "own_thread_reply",
        organization_id: @organization.id,
        channel_id: @message.channel.id,
        channel_name: @message.channel.name,
        root_message_id: root_id,
        message_preview: @message.plain_text.truncate(50),
        sender_name: @message.user.name,
        timestamp: @message.created_at.iso8601,
        message_html: reply_html,
        replies_count: updated_replies_count
      })
      # thread_unread_counts only if they follow the thread, such as a
      # member its root mentions: otherwise its parent shows no "M new" for
      # them (PCORE-481)
      if follower_ids.include?(membership.user_id) && membership.user_id != @message.user_id
        NotificationBroadcaster.deliver(user: membership.user, payload: {
          type: "thread_unread_counts",
          root_message_id: root_id,
          unread_count: participation.unread_count,
          channel_id: @message.channel.id,
          replies_count: updated_replies_count
        })
      end
    end
  end

  # "Also send to #channel": open channel timelines append the
  # reply. It is "channel_reply" rather than "new_message" so nobody gets a
  # second desktop notification on top of the thread_reply one, and the
  # channel's unread count (bumped once by UnreadTracker) goes to everyone.
  def broadcast_to_channel_timeline
    recipients = @message.channel.broadcast_recipients
    recipients.find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: {
        type: "channel_reply",
        organization_id: @organization.id,
        channel_id: @message.channel.id,
        root_message_id: @root_message.id,
        message: MessagePresenter.present(@message, organization: @organization, viewer: user,
          include_deleted: false, include_reactions: false, include_photo_url: false)
      })
    end

    recipients.where.not(id: @message.user_id).find_each do |user|
      NotificationBroadcaster.deliver(user: user, payload: user.unread_counts_payload)
    end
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
