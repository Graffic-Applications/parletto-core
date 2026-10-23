# Unfurls the first http(s) link in a message into a LinkPreview and tells
# the channel's viewers over NotificationsChannel ("link_preview" event).
# Runs after a message is created or edited. An edit that removes the link
# removes the preview; an edit that keeps the same link does not re-fetch.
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
    NotificationBroadcaster.deliver_to_users(users: recipients(message.channel), payload: {
      type: "link_preview",
      message_id: message.id,
      channel_id: message.channel_id,
      thread_root_id: message.thread_root_id,
      link_preview: preview&.as_client_json
    })
  end

  # Everyone in the organization can read a public channel; private channels
  # and DMs only go to their members.
  def recipients(channel)
    member_ids = if channel.public_channel?
      OrganizationMembership.where(organization_id: channel.organization_id).select(:user_id)
    else
      ChannelMembership.where(channel_id: channel.id).select(:user_id)
    end
    User.where(id: member_ids).find_each
  end
end
