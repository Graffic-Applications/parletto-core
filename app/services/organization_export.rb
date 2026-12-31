# An owner's JSON export of an organization (Settings → Details).
#
# Holds what the exporting user can read: public channels, plus private channels
# and DMs they are a member of. Private channels and DMs they are not in are left
# out entirely, messages included. Deleted channels and messages are left out too.
#
# Attachments are listed with an absolute download URL; the file bytes are not in
# the export. Custom emoji images are small, so their bytes are (base64). Polls
# are not exported yet. A channel's documents come with their history and
# comment threads, their files listed the same way.
class OrganizationExport
  def initialize(organization:, user:, base_url:)
    @organization = organization
    @user = user
    @base_url = base_url.to_s.chomp("/")
  end

  def as_json(*)
    {
      organization: organization_data,
      members: members_data,
      user_groups: user_groups_data,
      sidebar_sections: sidebar_sections_data,
      custom_emojis: custom_emojis_data,
      bots: bots_data,
      channels: channels_data,
      messages: messages_data,
      audit_events: audit_events_data
    }
  end

  def to_json(*)
    JSON.generate(as_json)
  end

  def filename
    "parletto-#{@organization.slug}-#{Date.current.iso8601}.json"
  end

  private

  def organization_data
    {
      name: @organization.name,
      slug: @organization.slug,
      created_at: @organization.created_at,
      # Days messages are kept, nil for forever
      message_retention_days: @organization.message_retention_days,
      # Shown once to people who join, nil when off
      welcome_message: @organization.welcome_message,
      # Members must turn on two-factor sign-in to use it
      require_two_factor: @organization.require_two_factor,
      exported_at: Time.current,
      parletto_version: Parletto::VERSION
    }
  end

  def members_data
    @organization.organization_memberships.includes(:user).order(:id).map do |membership|
      user = membership.user
      { id: user.id, name: user.name, email: user.email, time_zone: user.time_zone,
        title: user.title, pronouns: user.pronouns, role: membership.role, joined_at: membership.created_at,
        notification_schedule_days: user.notification_schedule_days,
        notification_schedule_start_minute: user.notification_schedule_start_minute,
        notification_schedule_end_minute: user.notification_schedule_end_minute,
        notification_schedule_hours: user.notification_schedule_hours,
        # Whether it is on, never the secret or recovery codes
        two_factor_enabled: user.two_factor_enabled? }
    end
  end

  # The audit log, oldest first. Users by id; deleted users are no longer in
  # members, so their name comes along.
  def audit_events_data
    @organization.audit_events.includes(:actor).order(:created_at, :id).map do |event|
      {
        action: event.action,
        actor: { id: event.actor_id, name: event.actor.name },
        target_type: event.target_type,
        target_id: event.target_id,
        metadata: event.metadata,
        created_at: event.created_at
      }
    end
  end

  # Bots, revoked ones too, without their tokens. user_id is the user
  # their messages and reactions are posted as.
  def bots_data
    @organization.bots.includes(:created_by).order(:created_at, :id).map do |bot|
      { id: bot.id, name: bot.name, user_id: bot.user_id, created_by_id: bot.created_by_id,
        created_at: bot.created_at, last_used_at: bot.last_used_at, revoked_at: bot.revoked_at }
    end
  end

  # User groups; members by user id, as in members
  def user_groups_data
    @organization.user_groups.includes(:user_group_memberships).order(:handle).map do |group|
      { handle: group.handle, name: group.name, member_ids: group.user_group_memberships.map(&:user_id).sort }
    end
  end

  # Custom emoji. The image is the file itself, base64, since emoji URLs are for
  # members only and expire; nil when it is missing from storage. An alias
  # has no image and its alias_for ("👍" or ":shipit:").
  def custom_emojis_data
    @organization.custom_emojis.includes(:alias_target, image_attachment: :blob).order(:name).map do |emoji|
      if emoji.alias?
        next { name: emoji.name, created_by_id: emoji.created_by_id, created_at: emoji.created_at, image: nil,
               alias_for: emoji.alias_for }
      end

      data = emoji.image_data
      image = data && {
        filename: emoji.image.blob.filename.to_s,
        content_type: emoji.image.blob.content_type,
        data: Base64.strict_encode64(data)
      }
      { name: emoji.name, created_by_id: emoji.created_by_id, created_at: emoji.created_at, image: image }
    end
  end

  # Sidebar sections. They are private, so only the exporting user's own, with
  # the exported channels and DMs listed under each
  def sidebar_sections_data
    channel_ids = @user.channel_memberships.where(channel_id: readable_channels.select(:id))
      .where.not(sidebar_section_id: nil).order(:channel_id).pluck(:sidebar_section_id, :channel_id)
      .group_by(&:first).transform_values { |pairs| pairs.map(&:last) }

    @user.sidebar_sections.where(organization: @organization).ordered.map do |section|
      { id: section.id, name: section.name, position: section.position, collapsed: section.collapsed, channel_ids: channel_ids.fetch(section.id, []) }
    end
  end

  def channels_data
    member_ids = ChannelMembership.where(channel_id: readable_channels.where.not(kind: :public_channel).select(:id))
      .order(:user_id).pluck(:channel_id, :user_id)
      .group_by(&:first).transform_values { |pairs| pairs.map(&:last) }

    bookmarks = ChannelBookmark.where(channel_id: readable_channels.select(:id)).ordered.group_by(&:channel_id)
    documents = ChannelDocument.where(channel_id: readable_channels.select(:id)).ordered
      .includes(rich_text_body: { embeds_attachments: :blob }, revisions: { rich_text_body: { embeds_attachments: :blob } },
                comment_threads: :comments)
      .group_by(&:channel_id)

    readable_channels.order(:id).map do |channel|
      data = {
        id: channel.id,
        name: channel.name,
        description: channel.description,
        kind: channel.kind,
        private: !channel.public_channel?,
        archived_at: channel.archived_at,
        only_owners_can_post: channel.only_owners_can_post,
        join_leave_messages_enabled: channel.join_leave_messages_enabled,
        # New members join it
        default_for_new_members: channel.default_for_new_members,
        created_at: channel.created_at
      }
      data[:member_ids] = member_ids.fetch(channel.id, []) unless channel.public_channel?
      # A DM with yourself, not one whose other member left
      data[:self_dm] = true if channel.self_dm?
      data[:bookmarks] = bookmarks.fetch(channel.id, []).map { |bookmark| bookmark_data(bookmark) }
      data[:documents] = documents.fetch(channel.id, []).map { |document| document_data(document) }
      data
    end
  end

  # One of the channel's documents with every saved version, oldest first.
  # Users by id, as in members; nil for a deleted account.
  def document_data(document)
    { title: document.title, created_by_id: document.created_by_id, created_at: document.created_at,
      version: document.lock_version, last_edited_by_id: document.last_edited_by_id, updated_at: document.updated_at,
      **rich_text_data(document.body),
      revisions: document.revisions.sort_by(&:version).map do |revision|
        { version: revision.version, editor_id: revision.editor_id, created_at: revision.created_at,
          **rich_text_data(revision.body) }
      end,
      comments: document.comment_threads.sort_by { |thread| [ thread.created_at, thread.id ] }.map { |thread| comment_thread_data(thread) } }
  end

  # A comment thread on a document's text, oldest first: the quote and where
  # it was, as offsets into the document's displayed text in UTF-16 code
  # units (DocumentText), and its comments, the first one opening it
  def comment_thread_data(thread)
    { quoted_text: thread.quoted_text, start_offset: thread.start_offset, end_offset: thread.end_offset,
      author_id: thread.author_id, created_at: thread.created_at, updated_at: thread.updated_at,
      resolved_at: thread.resolved_at, resolved_by_id: thread.resolved_by_id,
      comments: thread.comments.map do |comment|
        { author_id: comment.author_id, body: comment.body, created_at: comment.created_at }
      end }
  end

  # Rich text as HTML another server can read: a mention becomes its "@Name"
  # text, files are left out of the HTML and listed like a message's, and so
  # are the comment marks, which hold this server's thread ids
  def rich_text_data(rich_text)
    return { body_html: "", attachments: [] } unless rich_text&.body

    fragment = rich_text.body.fragment.replace(Message::MENTION_ATTACHMENT_SELECTOR) do |node|
      ERB::Util.html_escape(Nokogiri::HTML::DocumentFragment.parse(node["content"].to_s).text)
    end
    html = fragment.replace(ActionText::Attachment.tag_name) { "" }.to_html
    html = DocumentText.without_marks(html) if html.include?("<mark")
    { body_html: html, attachments: rich_text.embeds.map { |attachment| blob_data(attachment.blob) } }
  end

  # A channel bookmark, in bar order; created_by_id is a user id, as in members
  def bookmark_data(bookmark)
    { title: bookmark.title, url: bookmark.url, position: bookmark.position,
      created_by_id: bookmark.created_by_id, created_at: bookmark.created_at }
  end

  def messages_data
    messages = Message.not_deleted.where(channel_id: readable_channels.select(:id))
      .includes(:reactions, :pin, rich_text_content: { embeds_attachments: :blob })

    messages.find_each.map do |message|
      {
        id: message.id,
        channel_id: message.channel_id,
        user_id: message.user_id,
        created_at: message.created_at,
        edited_at: message.edited_at,
        plain_text: message.plain_text,
        # "message", or "system_join" for a "Bo joined #General" line
        kind: message.kind,
        thread_parent_id: message.thread_root_id,
        reactions: reactions_for(message),
        pin: message.pin && { pinned_by_id: message.pin.pinned_by_id, pinned_at: message.pin.created_at },
        attachments: attachments_for(message)
      }
    end
  end

  # Public channels, and private channels and DMs the user is a member of
  def readable_channels
    @readable_channels ||= @organization.channels.not_deleted
      .where(kind: :public_channel)
      .or(@organization.channels.not_deleted.where(id: @user.channel_memberships.select(:channel_id)))
  end

  def reactions_for(message)
    message.reactions.sort_by(&:id).each_with_object({}) do |reaction, by_emoji|
      (by_emoji[reaction.emoji] ||= []) << reaction.user_id
    end
  end

  def attachments_for(message)
    return [] unless message.rich_text_content

    message.rich_text_content.embeds.map { |attachment| blob_data(attachment.blob) }
  end

  def blob_data(blob)
    {
      filename: blob.filename.to_s,
      content_type: blob.content_type,
      byte_size: blob.byte_size,
      download_url: absolute_url(PresignedUrlService.url_for_blob(blob))
    }
  end

  def absolute_url(url)
    url.start_with?("/") ? "#{@base_url}#{url}" : url
  end
end
