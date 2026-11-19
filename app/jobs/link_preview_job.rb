# Unfurls the first http(s) link in a message into a LinkPreview and tells
# the channel's viewers (Channel#broadcast_recipients) over
# NotificationsChannel ("link_preview" event).
# Runs after a message is created or edited. An edit that removes the link
# removes the preview; an edit that keeps the same link does not re-fetch.
# The page image is re-hosted as a thumbnail (LinkPreviewThumbnail) before
# the preview is broadcast.
class LinkPreviewJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  # Enqueues the job if the message has a link, or had a preview to clear.
  def self.enqueue_for(message)
    return if LinkPreview.first_url_in(message.get_html_content).nil? && message.link_preview.nil?

    perform_later(message)
  end

  def perform(message)
    existing = message.link_preview
    url = LinkPreview.first_url_in(message.get_html_content) unless message.deleted?

    if url.nil?
      clear(message, existing)
      return
    end
    return if existing&.url == url

    attributes = LinkPreviewFetcher.fetch(url)
    if attributes.nil?
      clear(message, existing)
      return
    end

    preview = existing || message.build_link_preview
    preview.update!(attributes.merge(fetched_at: Time.current))
    LinkPreviewThumbnail.attach(preview)
    broadcast(message, preview)
  rescue ActiveRecord::RecordNotUnique
    # Another run for this message saved its preview first and broadcast it.
  end

  private

  def clear(message, existing)
    return unless existing

    existing.destroy!
    broadcast(message, nil)
  end

  def broadcast(message, preview)
    NotificationBroadcaster.deliver_to_users(users: message.channel.broadcast_recipients.find_each, payload: {
      type: "link_preview",
      message_id: message.id,
      channel_id: message.channel_id,
      thread_root_id: message.thread_root_id,
      link_preview: preview&.as_client_json
    })
  end
end
