# Sends a new message as a Web Push to the devices of the people
# it is for, so they hear about it with Parletto closed, and as a native push
# (NativePush: APNs, FCM) to their iOS and Android apps, by the same rules.
# Pushes go to:
#
# - the other members of a DM, unless they set it to "Only mentions" or
#   muted it
# - for a new message in a channel, from a person or a bot, the
#   members whose notification level is "All messages", as the in-app
#   notification does. Not for a thread reply, which goes by the thread.
# - everyone with a Mention of it: an @name, @channel/@here, a user group or
#   one of their notification keywords. MentionParserService already left
#   out the members who muted the channel (bar a direct @name, which gets
#   through mute like the in-app notification) and guests outside it.
# - for a thread reply, the thread's followers as of it: the people who
#   wrote, or are mentioned in, the root or a reply up to this one still
#   there, unless they muted the thread. Not the channel members
#   ThreadReplyService gave a participation only for the unread badge. The channel's notification level doesn't apply, as for
#   the in-app thread notification, which only checks the thread's mute.
#   ThreadParticipants is the one rule for both.
#
# Never the author, a bot, someone no longer in the organization or not in
# the channel, or someone who paused notifications. Nor someone
# with Parletto open in the foreground: a live PresenceChannel subscription
# from a visible page (Presence.active?, renewed every minute) means the
# browser shows the in-app notification instead. A page that is hidden, such
# as a PWA switched away from on a phone or the app in the background, keeps
# its cable but gets the push.
#
# Only devices still signed in: a subscription or native device whose session
# is gone or expired is deleted instead, since that device can no longer
# open Parletto and shouldn't go on getting message previews.
#
# A push service answering 404 or 410 has dropped the subscription, so it is
# deleted, and so is a native device whose token APNs or FCM calls invalid.
# Native devices of a platform without keys (NativePush.platforms) are
# skipped and kept. Every push also carries the app icon's badge, the
# recipient's unread total, the count the web app shows in the tab title: the
# iOS app's badge and an installed web app's (public/service-worker.js). Failures are logged; the job isn't retried, since a retry would
# notify again the devices that already got it.
class WebPushJob < ApplicationJob
  include PushDelivery

  queue_as :default

  discard_on ActiveJob::DeserializationError

  BODY_LENGTH = 140

  # Enqueues the job for a new message: any of them may notify someone, now
  # that a plain one goes to the members on "All messages". Never raises into
  # message creation.
  def self.enqueue_for(message)
    perform_later(message)
  rescue StandardError => e
    Rails.logger.error("WebPushJob: not enqueued for message #{message.id}: #{e.class}: #{e.message}")
  end

  def perform(message)
    return if message.deleted?

    mentioned_ids = message.mentions.pluck(:user_id).to_set
    platforms = NativePush.platforms
    outcome = Outcome.new
    skipped_active = []
    NativePush.session do |native|
      recipients(message, platforms, mentioned_ids, skipped_active).each do |user|
        payload = payload_for(message, mentioned: mentioned_ids.include?(user.id), preview: user.notification_previews)
        deliver_to_user(native, user, platforms, payload, outcome: outcome)
      end
    end
  ensure
    # One line per message, so the logs show which devices got it and who
    # was left out for having Parletto open. Ids only.
    if outcome
      Rails.logger.info("WebPushJob: message #{message.id} #{outcome} skipped_active=[#{skipped_active.join(', ')}]")
    end
  end

  private

  # +platforms+: the native platforms that can be sent to;
  # +mentioned_ids+: the users the message mentions. Adds to +skipped_active+
  # the ids of those left out for having Parletto in the foreground.
  def recipients(message, platforms, mentioned_ids, skipped_active = [])
    channel = message.channel
    participant_ids = ThreadParticipants.ids(message)
    candidate_ids = mentioned_ids.to_a | participant_ids.to_a
    if channel.dm?
      candidate_ids |= channel.channel_memberships.pluck(:user_id)
    elsif !message.thread_root_id
      candidate_ids |= channel.channel_memberships.where(notification_level: "all").pluck(:user_id)
    end
    candidate_ids -= [ message.author.id ] if message.author
    # Nor, in a DM, anyone who blocked the sender (UserBlock)
    candidate_ids -= message.blocked_recipient_ids.to_a

    memberships = channel.channel_memberships.where(user_id: candidate_ids).index_by(&:user_id)
    with_devices = PushSubscription.where(user_id: memberships.keys).distinct.pluck(:user_id) |
      NativePushDevice.where(user_id: memberships.keys, platform: platforms).distinct.pluck(:user_id)
    users = channel.organization.users.active.where(id: with_devices, bot: false)

    users.select do |user|
      level = memberships[user.id].notification_level
      next false if user.notifications_paused_until_active
      next false unless mentioned_ids.include?(user.id) || participant_ids.include?(user.id) || level == "all"
      # "Nothing": not even a mention, only threads they follow
      next false if level == "nothing" && !participant_ids.include?(user.id)

      next true unless Presence.active?(channel.organization_id, user.id)

      skipped_active << user.id
      false
    end
  end

  # { title, body, tag, url } and the action ids, as public/service-worker.js
  # shows it. Plain
  # text only, and nothing from attachments but their being there.
  #
  # The tag decides which earlier notification this one replaces on the
  # device: a post the previous one from its channel, a reply the previous
  # one from its thread. A mention of the recipient (+mentioned+: an @name,
  # @channel/@here, a group or one of their keywords) outside a DM keeps its
  # own, tagged by the message and titled like the in-app one.
  # useBrowserNotifications.ts gives the in-app notifications the same tags,
  # so a hidden tab with push on shows one of the two, not both.
  #
  # Without +preview+ (the recipient turned off "Include a preview of the
  # message in each notification") the body says who wrote and where, never
  # the text: "New message from Ana in #design".
  def payload_for(message, mentioned:, preview: true)
    channel = message.channel
    unless preview
      return payload_for(message, mentioned: mentioned).merge(
        body: NotificationPreview.hidden_body(sender: message.author_name, channel: channel, reply: message.thread_root_id.present?)
      )
    end

    text = message.plain_text.to_s.squish.presence || "Sent an attachment"
    if mentioned && !channel.dm?
      return {
        title: "#{message.author_name} mentioned you in #{channel.name}",
        body: text.truncate(BODY_LENGTH),
        tag: "mention-#{message.id}",
        url: url_for(message),
        **action_ids(message)
      }
    end

    {
      title: channel.dm? ? message.author_name : channel.name,
      body: (channel.dm? ? text : "#{message.author_name}: #{text}").truncate(BODY_LENGTH),
      tag: message.thread_root_id ? "thread-#{message.thread_root_id}" : "channel-#{channel.id}",
      url: url_for(message),
      **action_ids(message)
    }
  end

  # What the Android app's Reply and Mark as read need (PCORE-693): where to
  # post the reply and how far to mark read. Ids only, nothing to read.
  def action_ids(message)
    {
      organization_id: message.channel.organization_id,
      channel_id: message.channel_id,
      message_id: message.id,
      thread_root_id: message.thread_root_id
    }.compact
  end

  # The message link (messageLinks.ts): its channel, or its thread for a reply
  def url_for(message)
    path = "/organizations/#{message.channel.organization_id}/channels/#{message.channel_id}"
    path += "/threads/#{message.thread_root_id}" if message.thread_root_id
    "#{path}?message=#{message.id}"
  end
end
