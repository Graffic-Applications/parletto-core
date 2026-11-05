class MessageCreationService
  # Pass +poll+ (an unsaved Poll) to post it with the message in one save.
  # Pass +enforce_posting_restriction: false+ for a message that follows up one
  # already posted (a poll's results), which an announcement channel allows.
  def self.create(params:, user:, channel:, organization:, poll: nil, enforce_posting_restriction: true)
    message = Message.new(params)
    message.user = user
    message.channel = channel
    message.poll = poll if poll

    # Verify user has access to this channel
    unless user.channel_memberships.exists?(channel: channel)
      return message.tap { |m| m.errors.add(:base, "You don't have access to this channel.") }
    end

    # A revoked bot's DM (PCORE-296) takes no new messages
    if channel.read_only?
      return message.tap { |m| m.errors.add(:base, :read_only, message: Channel::READ_ONLY_ERROR) }
    end

    # Nor does any other archived channel (PCORE-375), until it is unarchived
    if channel.archived?
      return message.tap { |m| m.errors.add(:base, :archived, message: Channel::ARCHIVED_ERROR) }
    end

    # Announcement channels (PCORE-248): check forbidden? for a 403
    if enforce_posting_restriction && !channel.postable_by?(user)
      return message.tap { |m| m.errors.add(:base, :only_owners_can_post, message: Channel::ONLY_OWNERS_CAN_POST_ERROR) }
    end

    if message.save
      MentionParserService.parse_and_create(message: message, organization: organization, sender_user: user)
      # The unread callbacks ran before the mentions existed
      message.count_mentions_past_mute!
      LinkPreviewJob.enqueue_for(message)
      OutgoingWebhookJob.enqueue_for(message)
      WebPushJob.enqueue_for(message)

      # Auto-create thread participation for root messages (sender gets notifications by default)
      if message.thread_root_id.nil?
        ThreadParticipation.find_or_create_by!(user: user, root_message: message) do |tp|
          tp.muted = false
        end
      end

      # Unread counts are automatically handled by Message model callbacks via UnreadTracker concern
      MessageNotificationService.broadcast(message: message, organization: organization)
      message
    else
      message
    end
  end

  # True for a message refused because the channel only lets owners post, or
  # takes no posts at all, or is archived
  def self.forbidden?(message)
    %i[only_owners_can_post read_only archived].any? { |kind| message.errors.of_kind?(:base, kind) }
  end
end
