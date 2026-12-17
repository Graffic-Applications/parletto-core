# Unfurls the first http(s) link in a message into a LinkPreview and tells
# the channel's viewers (Channel#broadcast_recipients) over
# NotificationsChannel ("link_preview" event).
# Runs after a message is created or edited. An edit that removes the link
# removes the preview; an edit that keeps the same link does not re-fetch.
# The page image is re-hosted as a thumbnail (LinkPreviewThumbnail) before
# the preview is broadcast.
# Nothing is fetched for the link whose preview the author removed
# (Message#remove_link_preview!) or while the organization has link previews
# off (Organization#link_previews_enabled).
class LinkPreviewJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  # Enqueues the job if the message has a link, or had a preview to clear.
  def self.enqueue_for(message)
    url = LinkPreview.first_url_in(message.get_html_content)
    return unless message.link_preview || (
      url && !LinkPreview.message_link?(url) && message.channel.organization.link_previews_enabled?
    )

    perform_later(message)
  end

  # Sets (or with nil clears) the message's card for everyone who sees it.
  # message_unfurl_url is only the link, never the linked message: each
  # viewer fetches that under their own access.
  def self.broadcast(message, preview)
    unfurl_url = message.message_unfurl_url if !message.deleted? && message.channel.organization.link_previews_enabled?
    NotificationBroadcaster.deliver_to_users(users: message.channel.broadcast_recipients.find_each, payload: {
      type: "link_preview",
      message_id: message.id,
      channel_id: message.channel_id,
      thread_root_id: message.thread_root_id,
      link_preview: preview&.as_client_json,
      message_unfurl_url: unfurl_url
    })
  end

  def perform(message)
    existing = message.link_preview
    url = LinkPreview.first_url_in(message.get_html_content) unless message.deleted?

    # A message link is a message unfurl, which is never fetched
    if url.nil? || url == message.link_preview_removed_url || LinkPreview.message_link?(url)
      clear(message, existing)
      return
    end
    return if existing&.url == url

    # Off: an outdated preview still goes, so turning previews back on
    # doesn't show one for a link that is no longer in the message
    unless message.channel.organization.link_previews_enabled?
      clear(message, existing)
      return
    end

    attributes = LinkPreviewFetcher.fetch(url)
    if attributes.nil?
      clear(message, existing)
      return
    end
    # The author removed it while the page was being fetched
    return if Message.where(id: message.id, link_preview_removed_url: url).exists?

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
    self.class.broadcast(message, preview)
  end
end
