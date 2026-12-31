# A Web Push and a native push (APNs, FCM) for a new comment on a channel
# document, to the people DocumentCommentNotifier picked. As for a message
# (WebPushJob): not while they paused notifications, and not to someone with
# Parletto open in the foreground, whose tab shows the in-app notification
# instead. Tapping it opens the document at the thread. Devices are handled
# as in WebPushJob (PushDelivery); not retried, since a retry would notify
# again the devices that already got it.
class DocumentCommentPushJob < ApplicationJob
  include PushDelivery

  queue_as :default

  discard_on ActiveJob::DeserializationError

  BODY_LENGTH = 140

  # Never raises into posting the comment
  def self.enqueue_for(comment, user_ids, mentioned_ids)
    return if user_ids.empty?

    perform_later(comment, user_ids, mentioned_ids)
  rescue StandardError => e
    Rails.logger.error("DocumentCommentPushJob: not enqueued for comment #{comment.id}: #{e.class}: #{e.message}")
  end

  def perform(comment, user_ids, mentioned_ids)
    document = comment.thread.channel_document
    channel = document.channel
    platforms = NativePush.platforms
    with_devices = PushSubscription.where(user_id: user_ids).distinct.pluck(:user_id) |
      NativePushDevice.where(user_id: user_ids, platform: platforms).distinct.pluck(:user_id)
    users = channel.organization.users.active.where(id: with_devices, bot: false).to_a
    users = users.reject do |user|
      user.notifications_paused_until_active || Presence.active?(channel.organization_id, user.id)
    end
    return if users.empty?

    NativePush.session do |native|
      users.each do |user|
        deliver_to_user(native, user, platforms, payload_for(comment, document, mentioned: mentioned_ids.include?(user.id), preview: user.notification_previews))
      end
    end
  end

  private

  # { title, body, tag, url }; one notification per thread on the device.
  # Without +preview+ (User#notification_previews off) the body leaves out
  # the comment's text.
  def payload_for(comment, document, mentioned:, preview: true)
    author = comment.author&.name || "Someone"
    channel = document.channel
    {
      title: mentioned ? "#{author} mentioned you in #{document.title}" : "#{author} commented on #{document.title}",
      body: if preview
              comment.body.squish.truncate(BODY_LENGTH)
            else
              NotificationPreview.hidden_comment_body(sender: author, document_title: document.title)
            end,
      tag: "document-comment-#{comment.document_comment_thread_id}",
      url: "/organizations/#{channel.organization_id}/channels/#{channel.id}?tab=docs&doc=#{document.id}" \
        "&comment=#{comment.document_comment_thread_id}"
    }
  end
end
