class Message < ApplicationRecord
  include UnreadTracker
  include ApplicationConstants

  belongs_to :user
  belongs_to :channel
  belongs_to :thread_root, class_name: "Message", optional: true, counter_cache: :replies_count

  has_rich_text :content
  has_many :mentions, dependent: :destroy
  has_many :mentioned_users, through: :mentions, source: :user
  has_many :replies, class_name: "Message", foreign_key: :thread_root_id, dependent: :destroy
  has_many :thread_participations, foreign_key: :root_message_id, dependent: :destroy
  has_many :reactions, dependent: :destroy
  # Reactions added and removed on a bot's message, for its event feed
  has_many :reaction_events, dependent: :delete_all
  has_many :message_edits, dependent: :destroy
  has_one :poll, dependent: :destroy, autosave: true
  has_one :link_preview, dependent: :destroy
  has_one :pin, dependent: :destroy
  has_many :saved_messages, dependent: :destroy
  has_many :message_reminders, dependent: :destroy
  # Thread reply drafts under it (Draft)
  has_many :drafts, foreign_key: :parent_message_id, dependent: :delete_all
  # Members' choices among a bot's buttons (buttons), one each
  has_many :button_clicks, dependent: :delete_all
  # Reports about it keep the reporter and reason once it is gone
  has_many :content_reports, dependent: :nullify
  # The "Send later" row that posted it, if any
  has_one :scheduled_message, dependent: :nullify
  # "Send later" replies waiting to go in its thread
  has_many :scheduled_replies, class_name: "ScheduledMessage", foreign_key: :thread_root_id,
    inverse_of: :thread_root, dependent: :delete_all
  # The message this one forwards, shown as a card under the
  # comment to viewers who can still read it (see readable_by?)
  belongs_to :forwarded_message, class_name: "Message", optional: true
  has_many :forwards, class_name: "Message", foreign_key: :forwarded_message_id,
    inverse_of: :forwarded_message, dependent: :nullify

  # "message" is one someone wrote. "system_join" is the line posted when
  # someone joins a channel (JoinMessages), and the other system_ kinds
  # narrate leaving, being removed, renaming, the description, archiving,
  # pinning, going private and a group DM becoming a channel (ChannelEventMessages). A system line counts as no unread, mention or
  # notification, isn't searched, and takes no replies, reactions, pins,
  # saves or forwards. Not to be confused with the channel's kind (dm and so on).
  MESSAGE_KIND = "message".freeze
  SYSTEM_JOIN_KIND = "system_join".freeze
  SYSTEM_LEAVE_KIND = "system_leave".freeze
  SYSTEM_RENAME_KIND = "system_rename".freeze
  SYSTEM_DESCRIPTION_KIND = "system_description".freeze
  SYSTEM_ARCHIVE_KIND = "system_archive".freeze
  SYSTEM_UNARCHIVE_KIND = "system_unarchive".freeze
  SYSTEM_REMOVE_KIND = "system_remove".freeze
  SYSTEM_PIN_KIND = "system_pin".freeze
  SYSTEM_PRIVATE_KIND = "system_private".freeze
  SYSTEM_CONVERTED_KIND = "system_converted".freeze
  KINDS = [ MESSAGE_KIND, SYSTEM_JOIN_KIND, SYSTEM_LEAVE_KIND, SYSTEM_RENAME_KIND,
    SYSTEM_DESCRIPTION_KIND, SYSTEM_ARCHIVE_KIND, SYSTEM_UNARCHIVE_KIND, SYSTEM_REMOVE_KIND,
    SYSTEM_PIN_KIND, SYSTEM_PRIVATE_KIND, SYSTEM_CONVERTED_KIND ].freeze
  validates :kind, inclusion: { in: KINDS }

  validate :content_presence_and_length
  validate :buttons_are_valid

  # Buttons a bot posts under its message: [{ "id", "label", "style" }].
  # The id goes in the click's URL (ButtonClicksController) and comes back
  # in the bot's feed. nil without buttons.
  MAX_BUTTONS = 5
  MAX_BUTTON_LABEL_LENGTH = 40
  BUTTON_ID_FORMAT = /\A[A-Za-z0-9_-]{1,64}\z/
  BUTTON_STYLES = %w[primary danger default].freeze
  before_validation :normalize_buttons, if: :buttons_changed?
  validate :attachments_finished_uploading

  # Whitespace around the text, including the no-break and zero-width spaces
  # String#strip keeps, so content of only those is blank
  BLANK_TEXT_EDGES = /\A[[:space:]​-‍⁠﻿]+|[[:space:]​-‍⁠﻿]+\z/

  def has_attachments?
    html = get_html_content
    return false if html.blank?

    # Check for Trix attachment figures - look for figure elements with data-trix-attachment attribute
    # Also check for ActionText attachment tags (ActionText converts Trix attachments to action-text-attachment tags)
    html.include?("data-trix-attachment") ||
      html.match?(/<figure[^>]*data-trix-attachment/i) ||
      html.include?("action-text-attachment") ||
      html.match?(/<action-text-attachment/i)
  end

  def get_html_content
    # ActionText stores content in a separate table, but during assignment
    # we can access it via content.to_s or content.body.body
    # Try the simplest approach first

    return "" unless content

    # Method 1: Try to_s - this should work even if content.present? is false
    html = content.to_s.to_s rescue ""
    return html if html.present? && html.strip.length > 0

    # Method 2: If body exists, try to get the HTML from there
    begin
      if content.respond_to?(:body) && content.body
        if content.body.respond_to?(:body) && content.body.body.present?
          html = content.body.body.to_s
          return html
        end
      end
    rescue
    end

    ""
  end

  def plain_text_length
    return 0 unless content.present?
    content.to_plain_text.length
  end

  MENTION_ATTACHMENT_SELECTOR = "#{ActionText::Attachment.tag_name}[content-type='text/x-mention']".freeze

  # ActionText renders a mention (a content attachment with no caption) as an
  # empty string, so swap each one for its "@Name" text before converting.
  # With files: false the other attachments (files, shown as "[report.pdf]")
  # are left out, for an excerpt that shows them apart.
  def self.plain_text_for(html, files: true)
    fragment = ActionText::Content.new(html).fragment.replace(MENTION_ATTACHMENT_SELECTOR) do |node|
      name = Nokogiri::HTML::DocumentFragment.parse(node["content"].to_s).text
      ERB::Util.html_escape(name)
    end
    fragment = fragment.replace(ActionText::Attachment.tag_name) { " " } unless files
    ActionText::Content.new(fragment).to_plain_text
  end

  # The stored plain_text column holds this, refreshed on every save
  def content_plain_text
    return "" if content.body.blank?
    self.class.plain_text_for(content.body.to_html)
  end

  scope :recent, -> { order(created_at: :desc) }
  scope :not_deleted, -> { where(deleted_at: nil) }
  # Messages people wrote, without the system lines (kind above)
  scope :written, -> { where(kind: MESSAGE_KIND) }
  # What a channel's main timeline shows: root messages, and replies sent
  # with "Also send to #channel"
  scope :in_channel_timeline, -> { where(thread_root_id: nil).or(where(also_in_channel: true)) }

  # The threads a user follows, as in Slack: those whose root, or a reply
  # that isn't deleted, they wrote or are mentioned in (PCORE-484). The
  # Threads page and its sidebar dot list those that have a reply left, and
  # they alone show the parent's "M new". Following a thread by hand
  # (ThreadParticipation#following, PCORE-858) adds it, unfollowing takes it
  # out. The rule is here three ways, kept the same: involving (root by
  # root), thread_ids_by_newest_reply (a user's threads) and follower_ids (a
  # thread's people), and ThreadParticipants.followers.
  #
  # Roots +user+ is involved in, checked root by root: for roots already
  # narrowed down, such as those of their thread participations
  scope :involving, ->(user) {
    where("(messages.user_id = :id " \
      "OR EXISTS (SELECT 1 FROM messages mine WHERE mine.thread_root_id = messages.id " \
      "AND mine.user_id = :id AND mine.deleted_at IS NULL) " \
      "OR EXISTS (SELECT 1 FROM mentions WHERE mentions.message_id = messages.id AND mentions.user_id = :id) " \
      "OR EXISTS (SELECT 1 FROM messages mentioning INNER JOIN mentions ON mentions.message_id = mentioning.id " \
      "AND mentions.user_id = :id WHERE mentioning.thread_root_id = messages.id AND mentioning.deleted_at IS NULL) " \
      "OR EXISTS (SELECT 1 FROM thread_participations followed WHERE followed.root_message_id = messages.id " \
      "AND followed.user_id = :id AND followed.following = TRUE)) " \
      "AND NOT EXISTS (SELECT 1 FROM thread_participations unfollowed WHERE unfollowed.root_message_id = messages.id " \
      "AND unfollowed.user_id = :id AND unfollowed.following = FALSE)",
      id: user.id)
  }
  # Roots with a reply that isn't deleted
  scope :with_live_reply, -> {
    where("EXISTS (SELECT 1 FROM messages replies WHERE replies.thread_root_id = messages.id AND replies.deleted_at IS NULL)")
  }

  # The ids of the roots in +channels+ that +user+ is involved in and that
  # have a reply left, newest reply first. One query: the roots of the
  # user's messages (index_messages_on_user_id) and of the messages
  # mentioning them (index_mentions_on_user_id_and_created_at_and_id, then
  # the primary key), each with its newest live reply, one step back along
  # index_messages_on_live_replies. In one query, "user_id = ? OR id IN
  # (their replies)" read every message, and even without the OR, PostgreSQL
  # misjudged the thread count and read every root of the user's channels to
  # match them (PCORE-452).
  def self.thread_ids_by_newest_reply(user, channels)
    # PostgreSQL turns IN (subquery) into a join, guesses too many rows and
    # reads every message; ANY(ARRAY(...)) runs it first and walks the index
    # for its ids (33 ms to 12 ms at 500k, and the mentioned messages 31 ms
    # to 7 ms)
    pg = connection.adapter_name.match?(/postg/i)
    # SQLite's unary +, no index for that column: without it SQLite read
    # every root and every live message through their indexes instead of
    # looking up the mentioned messages by id. PostgreSQL has no + for times
    no_index = pg ? "" : "+"

    root_of = Arel.sql("COALESCE(messages.thread_root_id, messages.id)")
    # A root with replies, or a reply that isn't deleted: the roots without
    # replies, most of them, are never looked up
    live = "(#{no_index}messages.thread_root_id IS NULL AND messages.replies_count > 0) " \
      "OR (#{no_index}messages.thread_root_id IS NOT NULL AND #{no_index}messages.deleted_at IS NULL)"
    own_roots = unscoped.where(user_id: user.id).where(live).select(root_of)
    mentioned = "SELECT mentions.message_id FROM mentions WHERE mentions.user_id = :id"
    mentioned = pg ? "= ANY(ARRAY(#{mentioned}))" : "IN (#{mentioned})"
    mentioned_roots = unscoped.where("messages.id #{mentioned}", id: user.id).where(live).select(root_of)
    # Those they follow by hand, and not those they unfollowed
    by_hand = ->(following) { ThreadParticipation.where(user_id: user.id, following: following).select(:root_message_id) }
    followed_roots = unscoped.where(id: by_hand.(true), thread_root_id: nil).where("messages.replies_count > 0").select(:id)
    roots = "#{own_roots.to_sql} UNION #{mentioned_roots.to_sql} UNION #{followed_roots.to_sql}"
    roots = pg ? "= ANY(ARRAY(#{roots}))" : "IN (#{roots})"
    last_reply_at = "(SELECT MAX(replies.created_at) FROM messages replies " \
      "WHERE replies.thread_root_id = messages.id AND replies.deleted_at IS NULL)"

    unscoped.not_deleted.where(thread_root_id: nil).where("messages.id #{roots}")
      .where(channel_id: channels.select(:id))
      .where.not(id: by_hand.(false))
      .pluck(:id, Arel.sql(last_reply_at)).select { |_, at| at }
      .sort_by { |id, at| [ at, id ] }.reverse.map(&:first)
  end

  # The roots among +root_ids+ whose thread +user+ follows, as in Slack: the
  # threads the Threads page lists (involving). Only these show the parent's
  # "M new"; every channel member has a ThreadParticipation for the bell.
  def self.followed_root_ids(user, root_ids)
    return Set.new if root_ids.empty?

    unscoped.where(id: root_ids).involving(user).pluck(:id).to_set
  end

  # Who follows the thread of +root_id+ (involving, thread by thread): the
  # people who wrote, or are mentioned in, its root or a reply that isn't
  # deleted, and those who follow it by hand, less those who unfollowed it.
  # Three queries. ThreadParticipants.followers is the same, as of a reply,
  # for who the reply notifies.
  def self.follower_ids(root_id)
    thread = following_thread(root_id)
    authors = thread.distinct.pluck(:user_id).compact
    by_hand = ThreadParticipation.following_by_hand(root_id)
    (authors.to_set | Mention.where(message_id: thread.select(:id)).distinct.pluck(:user_id) |
      by_hand[true]) - by_hand[false]
  end

  # The messages whose authors, and the people they mention, follow the
  # thread of +root_id+: its root and the replies that aren't deleted, up to
  # the reply +through+ when given
  def self.following_thread(root_id, through: nil)
    replies = unscoped.where(thread_root_id: root_id, deleted_at: nil)
    replies = replies.where(id: ..through) if through
    unscoped.where(id: root_id).or(replies)
  end

  # Per root among +root_ids+, the oldest reply from someone else since
  # +user+ last opened the thread (the participation's last_read_at), in one
  # query: where the Threads page opens it and the thread panel's "New"
  # divider goes
  def self.first_new_reply_ids(user, root_ids)
    return {} if root_ids.empty?

    not_deleted.where(thread_root_id: root_ids)
      .joins("INNER JOIN thread_participations ON thread_participations.root_message_id = messages.thread_root_id")
      .where(thread_participations: { user_id: user.id })
      .where("thread_participations.last_read_at IS NULL OR messages.created_at > thread_participations.last_read_at")
      .where("messages.user_id <> :id OR messages.app_name IS NOT NULL", id: user.id)
      .group(:thread_root_id).minimum(:id)
  end

  # Per root among +messages+ with replies, when its newest reply that
  # isn't deleted was posted, in one query (none when no root has replies)
  def self.last_reply_times(messages)
    root_ids = messages.select { |message| message.thread_root_id.nil? && message.replies_count.to_i > 0 }.map(&:id)
    return {} if root_ids.empty?

    not_deleted.where(thread_root_id: root_ids).group(:thread_root_id).maximum(:created_at)
  end

  # How many faces a root's reply row shows, as in Slack
  THREAD_REPLIERS_LIMIT = 3

  # Per root among +messages+ with replies, the people who wrote its replies
  # that aren't deleted, whoever replied last first, at most
  # THREAD_REPLIERS_LIMIT, as { id:, name:, photo_url:, bot: } for the
  # reply row's faces. App messages have no face. Four queries (the
  # grouped replies, the users, their photos) however many roots, none when
  # no root has replies.
  def self.thread_repliers(messages)
    thread_repliers_of(messages.select { |message| message.thread_root_id.nil? && message.replies_count.to_i > 0 }.map(&:id))
  end

  # Message.thread_repliers by the roots' ids, for a reply's broadcast
  def self.thread_repliers_of(root_ids)
    return {} if root_ids.empty?

    latest = not_deleted.where(thread_root_id: root_ids, app_name: nil).group(:thread_root_id, :user_id)
      .pluck(:thread_root_id, :user_id, Arel.sql("MAX(messages.id)"))
    by_root = latest.group_by(&:first).transform_values do |rows|
      rows.sort_by { |_, _, last_id| -last_id }.first(THREAD_REPLIERS_LIMIT).map { |_, user_id, _| user_id }
    end
    users = User.where(id: by_root.values.flatten.uniq).includes(photo_attachment: :blob).index_by(&:id)
    by_root.transform_values do |user_ids|
      user_ids.filter_map { |user_id| users[user_id]&.then { |user| replier_json(user) } }
    end
  end

  # One face in a reply row: the user shape a message's own user has
  def self.replier_json(user)
    {
      id: user.id,
      name: user.shown_name,
      photo_url: user.photo.attached? ? PresignedUrlService.generate_for_user_photo(user: user)&.dig(:url) : nil,
      bot: user.bot?
    }
  end

  # For bot reads: per root among +messages+, how many replies
  # aren't deleted and the newest one's id, in one query. replies_count
  # counts deleted replies too. Roots with no live reply are left out.
  # The members' current choices on these messages' buttons, loaded in one
  # query (two with the users) for the ones that have buttons, none otherwise
  def self.preload_button_clicks(messages)
    with_buttons = messages.select { |message| message.buttons.present? }
    ActiveRecord::Associations::Preloader.new(records: with_buttons, associations: { button_clicks: :user }).call
  end

  # Who chose which button, oldest choice first, leaving out choices of a
  # button an edit has since removed
  def button_choices
    return [] if buttons.blank?

    ids = buttons.map { |button| button["id"] }
    button_clicks.sort_by { |click| [ click.clicked_at, click.id ] }
      .select { |click| ids.include?(click.button_id) }
      .map { |click| { button_id: click.button_id, user: { id: click.user.id, name: click.user.name }, clicked_at: click.clicked_at.iso8601(6) } }
  end

  def button(id)
    buttons&.find { |button| button["id"] == id }
  end

  def self.thread_summaries(messages)
    root_ids = messages.select { |message| message.thread_root_id.nil? }.map(&:id)
    return {} if root_ids.empty?

    not_deleted.where(thread_root_id: root_ids).group(:thread_root_id)
      .pluck(:thread_root_id, Arel.sql("COUNT(*)"), Arel.sql("MAX(messages.id)"))
      .to_h { |root_id, count, last_id| [ root_id, { reply_count: count, last_reply_id: last_id } ] }
  end

  # Case-insensitive substring match on the stored plain text. LIKE treats %
  # and _ as wildcards, so they are escaped to match literally. LOWER on both
  # sides, by the database, because PostgreSQL's LIKE is case-sensitive.
  # PostgreSQL serves this LIKE from a pg_trgm index on lower(plain_text). On
  # SQLite a leading-wildcard LIKE reads every row, so a term of 3 or more
  # characters first narrows to the rows the messages_fts trigram index
  # matches. Trigram matching folds case for all of Unicode, LOWER only for
  # ASCII, so it finds a superset and the LIKE still decides (PCORE-438).
  # Either database then reads every matching row and sorts them. With
  # `indexed: false` (Message.search, for a common term) the index is skipped,
  # so a newest-first walk of a channel can stop after a page. On PostgreSQL,
  # `|| ''` is what keeps the LIKE off the index on lower(plain_text).
  scope :matching_text, ->(query, indexed: true) {
    query = query.to_s
    pattern = "%#{sanitize_sql_like(query)}%"
    indexed &&= query.length >= 3
    if connection.adapter_name == "PostgreSQL"
      next where("LOWER(messages.plain_text#{" || ''" unless indexed}) LIKE LOWER(?) ESCAPE '\\'", pattern)
    end

    scope = where("LOWER(messages.plain_text) LIKE LOWER(?) ESCAPE '\\'", pattern)
    next scope unless indexed

    scope.where("messages.id IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?)", text_index_phrase(query))
  }

  # How many messages the index matches for +query+ (3 characters or more),
  # in the whole database, counting up to +limit+
  def self.text_index_matches(query, limit:)
    matches = if connection.adapter_name == "PostgreSQL"
      sanitize_sql([ "SELECT 1 FROM messages WHERE LOWER(plain_text) LIKE LOWER(?) ESCAPE '\\' LIMIT ?",
        "%#{sanitize_sql_like(query)}%", limit ])
    else
      sanitize_sql([ "SELECT 1 FROM messages_fts WHERE messages_fts MATCH ? LIMIT ?", text_index_phrase(query), limit ])
    end
    connection.select_value("SELECT COUNT(*) FROM (#{matches}) matches")
  end

  # A term the text index can't help with: under 3 characters, or in
  # COMMON_TERM_MATCHES messages or more in the whole database. Reading
  # channels newest first finds a page of it sooner than reading all its
  # matches does.
  COMMON_TERM_MATCHES = 2_000

  def self.common_term?(query)
    query.length < 3 || text_index_matches(query, limit: COMMON_TERM_MATCHES) >= COMMON_TERM_MATCHES
  end

  # +query+ as an FTS5 phrase: with the trigram tokenizer, any text containing
  # it, ignoring case
  def self.text_index_phrase(query)
    %("#{query.gsub('"', '""')}")
  end

  SEARCH_LIMIT = 50

  # The channels and DMs search reaches: the user's own, in this organization,
  # not deleted. Archived channels stay in, since members can still read them,
  # unless `archived` is false (a bot's org-wide search).
  def self.searchable_channels(user:, organization:, archived: true)
    channels = organization.channels.not_deleted.where(id: user.channel_memberships.select(:channel_id))
    archived ? channels : channels.not_archived
  end

  # The channel `in:<name>` picks (Message::SearchQuery), among the user's
  # searchable channels only, so naming any other channel finds nothing. DMs
  # are not matched by name (see search_dms). Case-insensitive.
  def self.search_channel(name, user:, organization:, archived: true)
    searchable_channels(user: user, organization: organization, archived: archived)
      .where.not(kind: :dm)
      .find_by("LOWER(channels.name) = LOWER(?)", name.to_s.squish)
  end

  # The DMs `in:@<name>` picks: the user's DMs, group DMs too, with
  # someone else whose full or display name starts with the prefix,
  # case-insensitive. A DM
  # with yourself counts when your own name matches.
  def self.search_dms(name_prefix, user:, organization:, archived: true)
    pattern = "#{sanitize_sql_like(name_prefix.to_s.squish)}%"
    solo_dms = ChannelMembership.group(:channel_id).having("COUNT(*) = 1").select(:channel_id)
    matching = ChannelMembership.joins(:user)
      .where("LOWER(users.name) LIKE LOWER(:pattern) ESCAPE '\\' OR LOWER(users.display_name) LIKE LOWER(:pattern) ESCAPE '\\'",
        pattern: pattern)
      .where("channel_memberships.user_id <> :me OR channel_memberships.channel_id IN (:solo)",
        me: user.id, solo: solo_dms)
      .select(:channel_id)
    searchable_channels(user: user, organization: organization, archived: archived).dm.where(id: matching)
  end

  # Messages matching the text in the channels and DMs the user is a member of
  # in this organization, newest first. Deleted messages are left out. Blank
  # text matches every message, so a filter alone lists the newest ones.
  # `channel_name` narrows to that channel (search_channel; none found means no
  # results), `channel_id` to that channel among them (in-channel search),
  # `dm_member_prefix` to the DMs search_dms finds, and
  # `author_prefix` to authors whose name starts with it, all
  # case-insensitive. `sent_before` and `sent_after` (dates) leave out that day
  # and everything after or before it, with days in `time_zone` (UTC when
  # nil). `sent_on` (a date) keeps that day only and `sent_during` (a range of
  # dates) those days, in the same zone. `is_thread` keeps thread replies.
  # `has_link` keeps messages with a link, `has_file` those with a file
  # and `has_image` those with an image file (with_files), `has_pin` pinned
  # ones and `has_reaction` those with a reaction (an EXISTS on each's
  # message_id index). `before` ({ created_at:, id: })
  # continues after that message, for paging. `archived: false` leaves out
  # archived channels (see searchable_channels). `limit` is the page size
  # (SEARCH_LIMIT + 1 to see if there is more); without it every match comes
  # back.
  #
  # A narrowed search for a common term (common_term?) skips the text index
  # and walks its channels newest first. So does any search with a `limit`
  # and no `author_prefix`, `is_thread` or has_ filter (with those, a walk could read whole
  # channels to fill a page). Over several channels, the walk takes the
  # newest `limit` messages of each channel through the (channel_id,
  # created_at, id) index (newest_per_channel), so its cost follows the page
  # size and the number of channels, not the term's matches (PCORE-441).
  def self.search(text, user:, organization:, channel_name: nil, channel_id: nil, dm_member_prefix: nil,
                  author_prefix: nil, sent_before: nil, sent_after: nil, sent_on: nil, sent_during: nil,
                  is_thread: false, has_link: false, has_file: false, has_image: false, has_pin: false,
                  has_reaction: false, time_zone: nil, before: nil, archived: true, limit: nil)
    channels = searchable_channels(user: user, organization: organization, archived: archived)
    channels = channels.where(id: channel_id) if channel_id
    if channel_name.present?
      channels = channels.where(id: search_channel(channel_name, user: user, organization: organization, archived: archived)&.id)
    end
    if dm_member_prefix.present?
      channels = channels.where(id: search_dms(dm_member_prefix, user: user, organization: organization, archived: archived).select(:id))
    end
    # The channel ids are loaded here rather than kept as a subquery, and go
    # in as an Arel IN list (below), which Rails never prepares. So the query
    # runs unprepared and its binds can't go generic: each run gets a plan for
    # its own values. A prepared statement switches to a generic plan from its
    # sixth run, and without the ids that plan reads every message in the
    # user's channels instead of using the trigram index (PCORE-438). String
    # conditions with ? don't prevent that, and a hash condition on one id
    # renders "= $n" and is prepared. The search test checks
    # pg_prepared_statements (PCORE-521).
    channel_ids = channels.ids
    narrowed = channel_id.present? || channel_name.present? || dm_member_prefix.present?
    per_channel = limit.present? && author_prefix.blank? &&
      !(is_thread || has_link || has_file || has_image || has_pin || has_reaction)
    indexed = text.length >= 3 && !((narrowed || per_channel) && common_term?(text))
    merged = per_channel && !indexed && channel_ids.size > 1
    results = not_deleted.written.order(created_at: :desc, id: :desc)
    if text.present?
      # PostgreSQL keeps statistics on lower(plain_text) for its index, so with
      # the term as a literal (newest_per_channel's to_sql) it judges each
      # channel's walk right. Kept off the index, the LIKE looks rare to it,
      # and it reads the whole channel and sorts instead of walking.
      results = results.matching_text(text, indexed: indexed || (merged && connection.adapter_name == "PostgreSQL"))
    end
    if author_prefix.present?
      # An app message's author is its app name, not the webhook's creator
      results = results.joins(:user).where(
        "(messages.app_name IS NULL AND (LOWER(users.name) LIKE LOWER(:prefix) ESCAPE '\\' OR " \
        "LOWER(users.display_name) LIKE LOWER(:prefix) ESCAPE '\\')) OR " \
        "LOWER(messages.app_name) LIKE LOWER(:prefix) ESCAPE '\\'",
        prefix: "#{sanitize_sql_like(author_prefix)}%"
      )
    end
    zone = time_zone || ActiveSupport::TimeZone["UTC"]
    results = results.where(messages: { created_at: ...sent_before.in_time_zone(zone) }) if sent_before
    results = results.where(messages: { created_at: sent_after.next_day.in_time_zone(zone).. }) if sent_after
    [ sent_on && (sent_on..sent_on), sent_during ].compact.each do |days|
      results = results.where(messages: { created_at: days.first.in_time_zone(zone)...days.last.next_day.in_time_zone(zone) })
    end
    results = results.where.not(thread_root_id: nil) if is_thread
    results = results.where(has_link: true) if has_link
    results = results.with_files(organization) if has_file
    results = results.with_files(organization, images: true) if has_image
    results = results.where("EXISTS (SELECT 1 FROM pins WHERE pins.message_id = messages.id)") if has_pin
    results = results.where("EXISTS (SELECT 1 FROM reactions WHERE reactions.message_id = messages.id)") if has_reaction
    if before
      # The first condition is implied by the second; it lets an index on
      # created_at start the walk at the cursor
      results = results.where(
        "messages.created_at <= :created_at AND " \
        "(messages.created_at < :created_at OR (messages.created_at = :created_at AND messages.id < :id))",
        before
      )
    end
    results = if merged
      newest_per_channel(results, channel_ids, limit)
    else
      results.where(arel_table[:channel_id].in(channel_ids))
    end
    limit ? results.limit(limit) : results
  end

  # Messages with an organization file embedded, the files search results and
  # MessagePresenter list (images only: a content type of image/*). An EXISTS
  # per message through the unique indexes on action_text_rich_texts
  # (record_type, record_id, name) and active_storage_attachments
  # (record_type, record_id, name, blob_id), then the blob by id.
  def self.with_files(organization, images: false)
    sql = <<~SQL.squish
      EXISTS (SELECT 1 FROM action_text_rich_texts
        INNER JOIN active_storage_attachments
          ON active_storage_attachments.record_type = 'ActionText::RichText'
          AND active_storage_attachments.record_id = action_text_rich_texts.id
          AND active_storage_attachments.name = 'embeds'
        INNER JOIN active_storage_blobs ON active_storage_blobs.id = active_storage_attachments.blob_id
        WHERE action_text_rich_texts.record_type = 'Message'
          AND action_text_rich_texts.record_id = messages.id
          AND action_text_rich_texts.name = 'content'
          AND active_storage_blobs.key LIKE :files ESCAPE '\\'
          #{"AND active_storage_blobs.content_type LIKE 'image/%'" if images})
    SQL
    where(sql, files: "#{sanitize_sql_like("organizations/#{organization.id}/files/")}%")
  end

  # Channels per UNION ALL in newest_per_channel. SQLite allows 500 terms in
  # one compound SELECT (SQLITE_MAX_COMPOUND_SELECT).
  PER_CHANNEL_UNION_SIZE = 250

  # +relation+'s newest +limit+ messages overall, as the newest +limit+ of
  # each channel merged: one LIMITed walk per channel, newest first, in
  # a UNION ALL inside the one query. Each arm stops after +limit+ rows, so
  # it reads the channel's index and rows only as far back as that page.
  # The arms render with literals (to_sql, values quoted by the adapter),
  # which also keeps PostgreSQL's plan per channel. The result is ordered like
  # +relation+.
  def self.newest_per_channel(relation, channel_ids, limit, union_size: PER_CHANNEL_UNION_SIZE)
    limit = Integer(limit)
    candidates = channel_ids.each_slice(union_size).map do |slice|
      arms = slice.map.with_index do |id, i|
        "SELECT * FROM (#{relation.where(channel_id: id).limit(limit).select(:id, :created_at).to_sql}) arm_#{i}"
      end
      "SELECT id FROM (#{arms.join(' UNION ALL ')}) newest ORDER BY created_at DESC, id DESC LIMIT #{limit}"
    end
    union = candidates.map.with_index { |sql, i| "SELECT id FROM (#{sql}) part_#{i}" }.join(" UNION ALL ")
    where(arel_table[:id].in(Arel.sql(union))).order(created_at: :desc, id: :desc)
  end

  before_save :store_plain_text

  # Set by an import replaying history: no unread counts and no
  # last_message_at per message; ImportSupport#mark_read settles both once
  attr_accessor :imported

  # The people its mention chips name who are not in the channel and were
  # not added (MentionParserService), for the sender's notice. Set for the
  # request that saved it only; nothing stores it.
  attr_writer :unresolved_mentions

  def unresolved_mentions
    @unresolved_mentions || []
  end

  # A system line doesn't move the channel up the sidebar
  after_create_commit :update_channel_last_message_at, unless: -> { imported || system? }
  # A message or reply in a DM someone closed brings it back to their
  # sidebar, except for one who blocked its author (PCORE-827)
  after_create_commit :reopen_closed_conversation, if: -> { channel.dm? }, unless: -> { imported || system? }
  # Unread counts are automatically handled by UnreadTracker concern via after_create callbacks

  def root?
    thread_root_id.nil?
  end

  # Shown in the channel's timeline: a root, or a reply also sent there
  def in_channel_timeline?
    root? || also_in_channel?
  end

  def deleted?
    deleted_at.present?
  end

  # A line the app posted, such as "Bo joined #General", not one someone wrote
  def system?
    kind != MESSAGE_KIND
  end

  def forward?
    forwarded_message_id.present?
  end

  # Posted by an incoming webhook: shown under the webhook's name,
  # as nobody's own message, though user_id holds the webhook's creator
  def app_message?
    app_name.present?
  end

  # The user who wrote it, or nil for an app message
  def author
    app_message? ? nil : user
  end

  # The display name when they set one (PCORE-981)
  def author_name
    app_message? ? app_name : user.shown_name
  end

  # The members of its DM who blocked its author: it is not delivered to them
  # (no live message, unread count, mention or push). Empty outside DMs.
  # See UserBlock.
  def blocked_recipient_ids
    @blocked_recipient_ids ||= UserBlock.blocker_ids_for(sender: author, channel: channel)
  end

  # { id:, name: } for search results, cards and the like; id is nil for an app
  def author_summary
    { id: author&.id, name: author_name }
  end

  # Whether +user+ can read this message: it isn't deleted and they are a
  # member of its channel, which isn't deleted. Nobody (nil) can.
  # member_channel_ids, the user's channel ids among a page's, saves the query.
  def readable_by?(user, member_channel_ids: nil)
    return false if user.nil? || deleted? || channel.deleted?
    return member_channel_ids.include?(channel_id) if member_channel_ids

    user.channel_memberships.exists?(channel_id: channel_id)
  end

  def thread_root_or_self
    thread_root || self
  end

  def reactions_grouped_by_emoji
    # Preloaded reactions (with their users) are used as they are, so a page
    # of messages doesn't run a query per message
    records = reactions.loaded? ? reactions : reactions.includes(:user)
    grouped = records.group_by(&:emoji)
    grouped.map do |emoji, reaction_records|
      {
        emoji: emoji,
        count: reaction_records.count,
        users: reaction_records.map(&:user)
      }
    end
  end

  def edited?
    edited_at.present?
  end

  def edit_count
    message_edits.count
  end

  # Slack's × on a link preview: drops the card (and its thumbnail) for
  # everyone and remembers the link, so LinkPreviewJob doesn't unfurl it
  # again on a later edit. Not an edit: edited_at stays as it is.
  # Returns false when there was no preview.
  # The message link (LinkPreview.message_link?) to show as a message unfurl:
  # the first link in the message when it is one and the author hasn't
  # removed it. Only the link: each viewer fetches the card for themselves.
  def message_unfurl_url
    html = get_html_content
    return nil unless html.include?("message=")

    url = LinkPreview.first_url_in(html)
    url if url && url != link_preview_removed_url && LinkPreview.message_link?(url)
  end

  # The author's ×, on a link preview or a message unfurl alike
  def remove_link_preview!
    preview = link_preview
    url = preview&.url || message_unfurl_url
    return false unless url

    transaction do
      update_columns(link_preview_removed_url: url, updated_at: Time.current)
      preview&.destroy!
    end
    association(:link_preview).reset
    LinkPreviewJob.broadcast(self, nil)
    true
  end

  private

  # Keys as strings, a left-out style as "default", and an empty list as
  # none. Anything not a list of objects stays for buttons_are_valid.
  def normalize_buttons
    list = buttons
    list = list.to_unsafe_h if list.respond_to?(:to_unsafe_h)
    return self.buttons = nil if list.blank?
    return unless list.is_a?(Array) && list.all? { |b| b.is_a?(Hash) || b.respond_to?(:to_unsafe_h) }

    self.buttons = list.map do |button|
      button = (button.respond_to?(:to_unsafe_h) ? button.to_unsafe_h : button).stringify_keys
      label = button["label"].is_a?(String) ? button["label"].strip : button["label"]
      { "id" => button["id"], "label" => label, "style" => button["style"].presence || "default" }
    end
  end

  def buttons_are_valid
    return if buttons.nil?

    unless buttons.is_a?(Array) && buttons.all?(Hash)
      return errors.add(:buttons, "must be a list of objects with id, label and style")
    end

    errors.add(:buttons, "can be at most #{MAX_BUTTONS} per message") if buttons.size > MAX_BUTTONS
    if buttons.any? { |b| !b["id"].is_a?(String) || !b["id"].match?(BUTTON_ID_FORMAT) }
      errors.add(:buttons, "need an id of 1 to 64 letters, digits, - or _")
    end
    if buttons.any? { |b| !b["label"].is_a?(String) || b["label"].empty? || b["label"].length > MAX_BUTTON_LABEL_LENGTH }
      errors.add(:buttons, "need a label of 1 to #{MAX_BUTTON_LABEL_LENGTH} characters")
    end
    unless buttons.all? { |b| BUTTON_STYLES.include?(b["style"]) }
      errors.add(:buttons, "style must be primary, danger or default")
    end
    errors.add(:buttons, "ids must be unique in a message") if buttons.map { |b| b["id"] }.uniq.size < buttons.size
  end

  def content_presence_and_length
    html = get_html_content

    # A forward's comment is optional: the forwarded card is the message
    return if forward? && content.body.blank?
    return if validate_html_presence(html)

    # Check for both Trix attachments (data-trix-attachment) and ActionText attachments (action-text-attachment)
    # ActionText converts Trix attachments to action-text-attachment tags when processing
    has_attachments = html.include?("data-trix-attachment") ||
                      html.include?("action-text-attachment") ||
                      html.match?(/<figure[^>]*data-trix-attachment/i) ||
                      html.match?(/<action-text-attachment/i)

    plain_text = extract_plain_text(html)

    return if validate_content_not_blank(has_attachments, plain_text)

    validate_content_length(plain_text)
  end

  def validate_html_presence(html)
    if html.blank? || html.strip.empty?
      errors.add(:content, "can't be blank")
      true
    else
      false
    end
  end

  def extract_plain_text(html)
    extract_plain_text_from_nokogiri(html) || extract_plain_text_from_action_text || ""
  end

  def extract_plain_text_from_nokogiri(html)
    doc = Nokogiri::HTML::DocumentFragment.parse(html)
    doc.text.to_s.gsub(BLANK_TEXT_EDGES, "")
  rescue StandardError
    nil
  end

  def extract_plain_text_from_action_text
    return nil unless content.respond_to?(:to_plain_text)

    content.to_plain_text.to_s.gsub(BLANK_TEXT_EDGES, "")
  rescue StandardError
    nil
  end

  def validate_content_not_blank(has_attachments, plain_text)
    return false if has_attachments || plain_text.length > 0

    errors.add(:content, "can't be blank")
    true
  end

  def validate_content_length(plain_text)
    return if plain_text.length <= ApplicationConstants::MAX_MESSAGE_LENGTH

    errors.add(:content, "is too long (maximum is #{ApplicationConstants::MAX_MESSAGE_LENGTH} characters)")
  end

  # Rejects content that still references an in-flight Trix upload (no sgid,
  # url or inline content). Saving it would persist a broken attachment.
  def attachments_finished_uploading
    return unless content&.body

    unresolved = content.body.fragment.find_all(ActionText::Attachment.tag_name).any? do |node|
      node["sgid"].blank? && node["url"].blank? && node["content"].blank?
    end
    return unless unresolved

    errors.add(:content, "has an attachment that hasn't finished uploading. Wait for the upload to finish and send again.")
  end

  def store_plain_text
    self.plain_text = content_plain_text
    self.has_link = LinkPreview.first_url_in(content.body&.to_html).present?
  end

  def update_channel_last_message_at
    channel.update_column(:last_message_at, created_at)
  end

  def reopen_closed_conversation
    ChannelMembership.reopen_closed!(channel) { blocked_recipient_ids }
  end
end
