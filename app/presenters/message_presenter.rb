# Presenter for serializing Message objects to JSON.
# Consolidates duplicated message_json methods across controllers.
#
# Usage:
#   MessagePresenter.new(message, organization: org).to_h
#   MessagePresenter.new(message, organization: org, include_reactions: false).to_h
#
class MessagePresenter
  include MessagesHelper
  include ChannelSummaries

  FORWARD_EXCERPT_LENGTH = 300

  attr_reader :message, :organization, :options

  # @param message [Message] The message to present
  # @param organization [Organization] The organization context (for mention highlighting)
  # @param options [Hash] Optional flags to control output
  # @option options [Boolean] :include_deleted (true) Include deleted/deleted_at fields
  # @option options [Boolean] :include_reactions (true) Include reactions data
  # @option options [Boolean] :include_photo_url (true) Include user photo URL
  # @option options [User] :viewer (Current.user) Whose own poll vote to
  #   include, and who must be able to read a forwarded message to see its card
  # @option options [Hash] :thread_summaries Message.thread_summaries of the
  #   page, so a bot viewer's reply counts take no query per message
  # @option options [Hash] :thread_mutes root id => muted for the viewer
  #   (ThreadParticipation.state_by_root); with it, a root message has
  #   thread_participation_muted
  # @option options [Set] :thread_following the roots whose thread the viewer
  #   follows (Message.followed_root_ids); with it, a root message has following
  # @option options [Hash] :thread_unread_counts root id => the viewer's new
  #   replies, with :last_reply_times (Message.last_reply_times); with them a
  #   root message has thread_unread_count and last_reply_at
  # @option options [Hash] :thread_repliers Message.thread_repliers of the
  #   page; with it, a root message has repliers
  # @option options [Set] :forwarded_channel_ids The viewer's channel ids among
  #   the page's forwarded messages (ChannelSummaries#forwarded_card_options),
  #   so a forward's card takes no membership query
  def initialize(message, organization:, **options)
    @message = message
    @organization = organization
    @options = {
      include_deleted: true,
      include_reactions: true,
      include_photo_url: true
    }.merge(options)
  end

  def to_h
    result = base_attributes
    result.merge!(deleted_attributes) if options[:include_deleted]
    result[:user] = message.app_message? ? nil : user_attributes
    # The incoming webhook that posted it, shown with an APP badge
    result[:app] = message.app_message? ? { name: message.app_name } : nil
    result[:reactions] = reactions_attributes if options[:include_reactions]
    result[:poll] = message.deleted? ? nil : message.poll&.as_json_for(viewer)
    # A bot's buttons, and who chose which (Message.preload_button_clicks
    # loads a page's choices at once)
    result[:buttons] = message.deleted? ? nil : message.buttons
    result[:button_choices] = message.deleted? ? [] : message.button_choices
    result[:forwarded] = message.forward? && !message.deleted? ? forwarded_attributes : nil
    # The author (or an owner) removed the link preview; people only
    result[:link_preview_removed] = true if message.link_preview_removed_url.present? && !viewer&.bot?
    # When it was last edited, for the "(edited)" tooltip; people only
    result[:edited_at] = message.edited_at.iso8601 if message.edited? && !viewer&.bot?
    # Whether the message @mentions the bot reading it, so it can
    # tell what is addressed to it. Only a bot's reads have it.
    result[:mentions_bot] = mentions_viewer? if viewer&.bot?
    # So a bot knows when to read the thread: only replies that
    # aren't deleted count, and last_reply_id is the newest one's id
    result.merge!(thread_summary) if viewer&.bot?
    # The files in the message, with where the bot downloads them
    result[:attachments] = attachments_attributes if viewer&.bot?
    # The viewer's thread bell: muted or not, nil when they
    # aren't in the thread, which the server counts as muted
    if options.key?(:thread_mutes) && message.thread_root_id.nil?
      result[:thread_participation_muted] = options[:thread_mutes][message.id]
    end
    # Whether the viewer follows the thread (Message.involving), for the
    # menus' Follow/Unfollow thread; people only
    if options.key?(:thread_following) && message.thread_root_id.nil?
      result[:following] = options[:thread_following].include?(message.id)
    end
    # The viewer's new replies in the thread and when its newest reply
    # was posted, for the parent's "N replies · M new" row
    if options.key?(:thread_unread_counts) && message.thread_root_id.nil?
      result[:thread_unread_count] = options[:thread_unread_counts].fetch(message.id, 0)
      result[:last_reply_at] = options[:last_reply_times][message.id]&.iso8601
    end
    # The faces before "N replies", whoever replied last first
    # (Message.thread_repliers); people only
    if options.key?(:thread_repliers) && message.thread_root_id.nil?
      result[:repliers] = options[:thread_repliers].fetch(message.id, [])
    end
    result
  end

  # Convenience class method for simple cases
  def self.present(message, organization:, **options)
    new(message, organization: organization, **options).to_h
  end

  # Present a collection of messages
  def self.present_collection(messages, organization:, **options)
    messages.map { |m| present(m, organization: organization, **options) }
  end

  private

  def base_attributes
    {
      id: message.id,
      # "message", or "system_join" for "Bo joined #General" (Message::KINDS)
      kind: message.kind,
      content: content,
      # nil for an app message, so no client treats it as its own
      user_id: message.author&.id,
      channel_id: message.channel_id,
      thread_root_id: message.thread_root_id,
      # A reply also shown in the channel's timeline
      also_in_channel: message.also_in_channel?,
      created_at: message.created_at.iso8601,
      updated_at: message.updated_at.iso8601,
      edited: message.edited?,
      reply_count: message.replies_count || 0,
      link_preview: link_preview_attributes,
      message_unfurl_url: message_unfurl_url
    }
  end

  # Only the link: what it shows depends on who reads it, so each viewer
  # fetches the card (MessageUnfurlsController). Off with link previews.
  def message_unfurl_url
    return nil if message.deleted? || organization&.link_previews_enabled == false

    message.message_unfurl_url
  end

  # Hidden, not deleted, while the organization has link previews off
  def link_preview_attributes
    return nil if message.deleted? || organization&.link_previews_enabled == false

    message.link_preview&.as_client_json
  end

  # A deleted message keeps its text only for the show endpoint, which limits
  # it to the author and organization owners
  def content
    return "" if message.deleted?

    highlight_mentions(message.get_html_content, organization: organization, message: message)
  end

  def viewer
    options.fetch(:viewer) { Current.user }
  end

  # From :thread_summaries (Message.thread_summaries for a page) when given
  def thread_summary
    summaries = options.fetch(:thread_summaries) { Message.thread_summaries([ message ]) }
    summaries.fetch(message.id, { reply_count: 0, last_reply_id: nil })
  end

  # The organization files the message embeds, in the order they were added:
  # a bot's or a person's alike. Other embeds (custom emoji, mentions) aren't
  # files.
  def attachments_attributes
    return [] if message.deleted?

    message.content.embeds.sort_by(&:id).map(&:blob)
      .select { |blob| blob.key.start_with?("organizations/#{organization&.id}/files/") }
      .map do |blob|
        {
          id: blob.id,
          filename: blob.filename.to_s,
          content_type: blob.content_type,
          byte_size: blob.byte_size,
          download_path: "/api/v1/channels/#{message.channel_id}/messages/#{message.id}/attachments/#{blob.id}"
        }
      end
  end

  # From preloaded mentions when there are some
  def mentions_viewer?
    if message.mentions.loaded?
      message.mentions.any? { |mention| mention.user_id == viewer.id }
    else
      message.mentions.exists?(user_id: viewer.id)
    end
  end

  # The card of a forwarded message. It is shown only to a viewer
  # who can still read the original, so a forward never leaks a private
  # channel or DM; everyone else gets just available: false.
  def forwarded_attributes
    original = message.forwarded_message
    return { available: false } unless original&.readable_by?(viewer, member_channel_ids: options[:forwarded_channel_ids])

    {
      available: true,
      id: original.id,
      channel_id: original.channel_id,
      thread_root_id: original.thread_root_id,
      channel: channel_summary(original.channel, viewer: viewer),
      created_at: original.created_at.iso8601,
      excerpt: original.plain_text.to_s.squish.truncate(FORWARD_EXCERPT_LENGTH),
      user: original.author_summary
    }
  end

  def deleted_attributes
    {
      deleted: message.deleted?,
      deleted_at: message.deleted_at&.iso8601
    }
  end

  def user_attributes
    attrs = {
      id: message.user.id,
      # The display name when they set one, else the full name (PCORE-981);
      # the popover shows both
      name: message.user.shown_name,
      full_name: message.user.name,
      display_name: message.user.display_name,
      # No email: messages go to every member, also over cable
      # The user popover's local time
      time_zone: message.user.time_zone,
      # Shown in the user popover
      title: message.user.title,
      pronouns: message.user.pronouns,
      # The Guest badge in the user popover
      guest: organization&.guest_user_ids&.include?(message.user.id) || false,
      # Posted with a bot token, shown with a BOT badge
      bot: message.user.bot?
    }

    if options[:include_photo_url]
      attrs[:photo_url] = message.user.photo.attached? ?
        PresignedUrlService.generate_for_user_photo(user: message.user)&.dig(:url) : nil
    end

    attrs
  end

  def reactions_attributes
    message.reactions_grouped_by_emoji.map do |reaction_data|
      {
        emoji: reaction_data[:emoji],
        users: reaction_data[:users].map { |user| { id: user.id, name: user.shown_name } }
      }
    end
  end
end
