# Sends a new message as a Web Push (PCORE-286) to the devices of the people
# it is for, so they hear about it with Parletto closed. Pushes go to:
#
# - the other members of a DM, unless they set it to "Only mentions" or
#   muted it
# - everyone with a Mention of it: an @name, @channel/@here, a user group or
#   one of their notification keywords. MentionParserService already left
#   out the members who muted the channel (bar a direct @name, which gets
#   through mute like the in-app notification) and guests outside it.
# - for a thread reply (PCORE-300), the thread's participants: the root's
#   author and the authors of earlier replies, unless they muted the thread.
#   Not the channel members ThreadReplyService gave a participation only for
#   the unread badge. The channel's notification level doesn't apply, as for
#   the in-app thread notification, which only checks the thread's mute.
#
# Never the author, a bot, someone no longer in the organization or not in
# the channel, or someone who paused notifications (PCORE-220). Nor someone
# with Parletto open: a live PresenceChannel subscription
# (Presence.connected?, renewed every minute) means the browser shows the
# in-app notification instead.
#
# Only devices still signed in: a subscription whose session is gone or
# expired (PCORE-299) is deleted instead, since that device can no longer
# open Parletto and shouldn't go on getting message previews.
#
# A push service answering 404 or 410 has dropped the subscription, so it is
# deleted. Failures are logged; the job isn't retried, since a retry would
# notify again the devices that already got it.
class WebPushJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  BODY_LENGTH = 140

  # Enqueues the job for a message that may notify someone. Never raises
  # into message creation.
  def self.enqueue_for(message)
    return unless message.channel.dm? || message.thread_root_id || message.mentions.exists?

    perform_later(message)
  rescue StandardError => e
    Rails.logger.error("WebPushJob: not enqueued for message #{message.id}: #{e.class}: #{e.message}")
  end

  def perform(message)
    return if message.deleted?

    payload = payload_for(message)
    recipients(message).each do |user|
      user.push_subscriptions.includes(:session).each do |subscription|
        if signed_in?(subscription)
          deliver(subscription, payload)
        else
          Rails.logger.info("WebPushJob: deleted subscription #{subscription.id}, its session is gone or expired")
          subscription.delete
        end
      end
    end
  end

  private

  def recipients(message)
    channel = message.channel
    mentioned_ids = message.mentions.pluck(:user_id).to_set
    participant_ids = thread_participant_ids(message)
    candidate_ids = mentioned_ids.to_a | participant_ids.to_a
    candidate_ids |= channel.channel_memberships.pluck(:user_id) if channel.dm?
    candidate_ids -= [ message.author.id ] if message.author

    memberships = channel.channel_memberships.where(user_id: candidate_ids).index_by(&:user_id)
    users = channel.organization.users.active
      .where(id: memberships.keys, bot: false)
      .where(id: PushSubscription.select(:user_id))

    users.select do |user|
      level = memberships[user.id].notification_level
      next false if user.notifications_paused_until_active
      next false unless mentioned_ids.include?(user.id) || participant_ids.include?(user.id) || level == "all"

      !Presence.connected?(channel.organization_id, user.id)
    end
  end

  # For a reply: who wrote the root or an earlier reply still there, less
  # those who muted the thread. Apps aren't anyone.
  def thread_participant_ids(message)
    return Set.new unless message.thread_root_id

    authors = Message.where(id: message.thread_root_id)
      .or(Message.where(thread_root_id: message.thread_root_id, id: ...message.id).not_deleted)
      .where(app_name: [ nil, "" ])
      .distinct.pluck(:user_id)
    muted = ThreadParticipation.where(root_message_id: message.thread_root_id, muted: true).pluck(:user_id)
    (authors - muted).to_set
  end

  # { title, body, tag, url }, as public/service-worker.js shows it. Plain
  # text only, and nothing from attachments but their being there.
  def payload_for(message)
    channel = message.channel
    text = message.plain_text.to_s.squish.presence || "Sent an attachment"
    {
      title: channel.dm? ? message.author_name : channel.name,
      body: (channel.dm? ? text : "#{message.author_name}: #{text}").truncate(BODY_LENGTH),
      tag: message.thread_root_id ? "thread-#{message.thread_root_id}" : "channel-#{channel.id}",
      url: url_for(message)
    }
  end

  # The message link (messageLinks.ts): its channel, or its thread for a reply
  def url_for(message)
    path = "/organizations/#{message.channel.organization_id}/channels/#{message.channel_id}"
    path += "/threads/#{message.thread_root_id}" if message.thread_root_id
    "#{path}?message=#{message.id}"
  end

  def signed_in?(subscription)
    subscription.session.present? && !subscription.session.expired?
  end

  def deliver(subscription, payload)
    case WebPush.deliver(subscription, payload)
    when :delivered
      subscription.update_column(:last_used_at, Time.current)
    when :gone
      subscription.delete
    end
  rescue StandardError => e
    Rails.logger.warn("WebPushJob: push to subscription #{subscription.id} failed: #{e.class}: #{e.message}")
  end
end
