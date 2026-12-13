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
# skipped and kept. A native push also sets the app icon's badge to the
# recipient's unread total, the count the web app shows in the tab title. Failures are logged; the job isn't retried, since a retry would
# notify again the devices that already got it.
class WebPushJob < ApplicationJob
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
    NativePush.session do |native|
      recipients(message, platforms, mentioned_ids).each do |user|
        payload = payload_for(message, mentioned: mentioned_ids.include?(user.id))
        user.push_subscriptions.includes(:session).each do |subscription|
          if signed_in?(subscription)
            deliver(subscription, payload)
          else
            Rails.logger.info("WebPushJob: deleted subscription #{subscription.id}, its session is gone or expired")
            subscription.delete
          end
        end
        deliver_native(native, user, platforms, payload)
      end
    end
  end

  private

  # +platforms+: the native platforms that can be sent to;
  # +mentioned_ids+: the users the message mentions
  def recipients(message, platforms, mentioned_ids)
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

      !Presence.active?(channel.organization_id, user.id)
    end
  end

  # { title, body, tag, url }, as public/service-worker.js shows it. Plain
  # text only, and nothing from attachments but their being there.
  #
  # The tag decides which earlier notification this one replaces on the
  # device: a post the previous one from its channel, a reply the previous
  # one from its thread. A mention of the recipient (+mentioned+: an @name,
  # @channel/@here, a group or one of their keywords) outside a DM keeps its
  # own, tagged by the message and titled like the in-app one.
  # useBrowserNotifications.ts gives the in-app notifications the same tags,
  # so a hidden tab with push on shows one of the two, not both.
  def payload_for(message, mentioned:)
    channel = message.channel
    text = message.plain_text.to_s.squish.presence || "Sent an attachment"
    if mentioned && !channel.dm?
      return {
        title: "#{message.author_name} mentioned you in #{channel.name}",
        body: text.truncate(BODY_LENGTH),
        tag: "mention-#{message.id}",
        url: url_for(message)
      }
    end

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

  def signed_in?(device)
    device.session.present? && !device.session.expired?
  end

  def deliver_native(native, user, platforms, payload)
    devices = user.native_push_devices.where(platform: platforms).includes(:session).to_a
    return if devices.empty?

    payload = payload.merge(badge: user.unread_counts_for_organizations.values.sum)
    devices.each do |device|
      unless signed_in?(device)
        Rails.logger.info("WebPushJob: deleted native push device #{device.id}, its session is gone or expired")
        next device.delete
      end

      case native.deliver(device, payload)
      when :delivered
        device.update_column(:last_used_at, Time.current)
      when :gone
        Rails.logger.info("WebPushJob: deleted native push device #{device.id}, #{device.platform} no longer knows its token")
        device.delete
      end
    rescue StandardError => e
      Rails.logger.warn("WebPushJob: native push to device #{device.id} failed: #{e.class}: #{e.message}")
    end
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
