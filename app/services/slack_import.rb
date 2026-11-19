# Imports an unzipped Slack workspace export (users.json,
# channels.json and one folder of YYYY-MM-DD.json files per channel) into an
# existing organization. Run by the operator with `parletto:import:slack`.
# docs/slack-import.md lists what is imported and skipped, in the wording of
# COUNTERS, which the summary prints.
#
# Slack users with an email become (or are matched to) Parletto users and
# organization members. Deleted Slack users and users without an email post
# under an archived account of their own (their name, no sign-in, not a
# member). Bots post as app messages under their name, and anyone the export
# has no name for as one "Slack import" placeholder per organization. Only
# public channels are imported.
#
# Running it again with the same export creates nothing new: each imported
# message stores its Slack `ts` in messages.import_ref, unique per channel.
# Each channel is imported in its own transaction, so a bad file aborts that
# channel and the import moves on to the next one. A dry run does it all in
# one transaction and rolls it back.
#
# Messages are created directly rather than through MessageCreationService, so
# nobody is notified and no link previews are fetched. Mentions of people still
# go through MentionParserService. The existing ts, members and thread
# participants of a channel are loaded once, so the queries grow with the
# messages created, not with the channel's size. Imported channels end up read
# for everyone.
class SlackImport
  include ImportSupport

  class Error < StandardError; end

  PLACEHOLDER_NAME = "Slack import".freeze
  SLACKBOT_ID = "USLACKBOT".freeze
  IMPORTED_SUBTYPES = [ nil, "thread_broadcast", "reply_broadcast", "bot_message", "me_message", "file_share" ].freeze
  # The summary's wording for everything counted besides users, channels,
  # messages and reactions, in the order it prints them. Lines with a count of
  # 0 are left out. docs/slack-import.md quotes each one.
  COUNTERS = {
    parentless_replies: "Thread replies whose parent is not in the export (imported as channel messages with a note)",
    files: "Files not imported (a line with the file name or link instead)",
    unknown_authors: "Messages by people not in users.json (posted by #{PLACEHOLDER_NAME})",
    deleted_messages: "Skipped deleted messages",
    empty_messages: "Skipped messages with no text",
    joins: "Skipped joins and leaves",
    channel_changes: "Skipped topic, purpose, name and archive changes",
    pins: "Skipped pins",
    reminders: "Skipped reminders",
    bookmarks: "Skipped bookmarks",
    unstorable: "Skipped messages Parletto can't store (too long or invalid)",
    non_messages: "Skipped entries that are not messages",
    unknown_emoji: "Skipped reactions with an emoji Parletto has no mapping for",
    unknown_reactors: "Skipped reactions by bots or people not in users.json",
    private_conversations: "Skipped private channels and direct messages"
  }.freeze
  # Unlisted subtypes are skipped as "Skipped other message types (subtype)"
  SKIPPED_SUBTYPES = {
    "tombstone" => :deleted_messages,
    "message_deleted" => :deleted_messages,
    "channel_join" => :joins,
    "channel_leave" => :joins,
    "group_join" => :joins,
    "group_leave" => :joins,
    "channel_topic" => :channel_changes,
    "channel_purpose" => :channel_changes,
    "channel_name" => :channel_changes,
    "channel_archive" => :channel_changes,
    "channel_unarchive" => :channel_changes,
    "pinned_item" => :pins,
    "unpinned_item" => :pins,
    "channel_pin" => :pins,
    "reminder_add" => :reminders,
    "reminder_delete" => :reminders,
    "bookmark_added" => :bookmarks,
    "bookmark_removed" => :bookmarks
  }.freeze
  DELETED_TEXT = "This message was deleted.".freeze
  PARENTLESS_NOTE = "<div><em>Reply in a Slack thread whose first message is not in the export</em></div>".freeze
  # Private channels, group DMs and DMs, in the exports that have them
  PRIVATE_FILES = %w[groups.json mpims.json dms.json].freeze

  # What import_messages keeps of a message for the replies after it
  Imported = Struct.new(:id, :root, :user_id)

  attr_reader :created_users, :users_reused, :archived_created, :archived_reused, :channels_created,
              :channels_reused, :messages, :replies, :messages_reused, :reactions, :counts, :other_subtypes,
              :channel_errors

  def initialize(organization:, path:, dry_run: false)
    @organization = organization
    @path = Pathname.new(path.to_s)
    @dry_run = dry_run
    @created_users = []
    @users_reused = 0
    @archived_created = 0
    @archived_reused = 0
    @channels_created = 0
    @channels_reused = 0
    @messages = 0
    @replies = 0
    @messages_reused = 0
    @reactions = 0
    @counts = Hash.new(0)
    @other_subtypes = Hash.new(0)
    @channel_errors = {}
  end

  def run
    raise Error, "#{@path} is not a directory. Unzip the Slack export and pass the folder." unless @path.directory?

    slack_users = read_json("users.json")
    slack_channels = read_json("channels.json")
    count_private_conversations
    if @dry_run
      ActiveRecord::Base.transaction do
        import(slack_users, slack_channels)
        raise ActiveRecord::Rollback
      end
    else
      import(slack_users, slack_channels)
    end
    self
  end

  def dry_run?
    @dry_run
  end

  def files_skipped
    @counts[:files]
  end

  def parentless_replies
    @counts[:parentless_replies]
  end

  def summary
    lines = []
    lines << "Dry run: nothing was saved. A real run would do this:" if @dry_run
    lines << "Users: #{@created_users.size} created, #{@users_reused} reused"
    lines << "Archived accounts (deleted in Slack or without an email, can't sign in): " \
             "#{@archived_created} created, #{@archived_reused} reused"
    lines << "Channels: #{@channels_created} created, #{@channels_reused} reused"
    lines << "Messages: #{@messages} imported (#{@replies} of them thread replies), #{@messages_reused} reused"
    lines << "Reactions: #{@reactions}"
    COUNTERS.each { |key, label| lines << "#{label}: #{@counts[key]}" if @counts[key].positive? }
    @other_subtypes.sort.each { |subtype, count| lines << "Skipped other message types (#{subtype}): #{count}" }
    @channel_errors.each { |name, error| lines << "Channel ##{name} not imported: #{error}" }
    if @created_users.any?
      lines << "Created users (send them an invitation or a link from bin/rails parletto:reset_password EMAIL=...):"
      @created_users.each { |user| lines << "  #{user.name} <#{user.email}>" }
    end
    lines.join("\n")
  end

  private

  def import(slack_users, slack_channels)
    import_users(slack_users)
    @channel_names_by_id = slack_channels.to_h { |slack_channel| [ slack_channel["id"].to_s, slack_channel["name"].to_s ] }
    @mrkdwn = Mrkdwn::Context.new(users_by_slack_id: @users_by_slack_id, names_by_slack_id: @names_by_slack_id,
                                  channel_names_by_id: @channel_names_by_id)
    slack_channels.each { |slack_channel| import_channel(slack_channel) }
  end

  def read_json(relative)
    file = @path.join(relative)
    raise Error, "#{file} is missing. Is #{@path} an unzipped Slack export?" unless file.file?

    entries = JSON.parse(file.read)
    raise Error, "#{file} is not a list" unless entries.is_a?(Array) && entries.all?(Hash)
    entries
  rescue JSON::ParserError => e
    raise Error, "#{file} is not valid JSON: #{e.message.lines.first&.strip}"
  end

  def count_private_conversations
    PRIVATE_FILES.each do |relative|
      next unless @path.join(relative).file?

      @counts[:private_conversations] += read_json(relative).size
    rescue Error
      # Not imported either way, so an unreadable one is no reason to stop
    end
  end

  # Maps every Slack user id with an email to a member of the organization.
  # The rest are remembered by name: bots for their app messages, deleted
  # users and users without an email for an archived account, created when
  # they first post or react.
  def import_users(slack_users)
    @users_by_slack_id = {}
    @names_by_slack_id = { SLACKBOT_ID => "Slackbot" }
    @bot_names = { SLACKBOT_ID => "Slackbot" }
    @archived_names = {}
    @archived_by_slack_id = {}

    emails = slack_users.filter_map { |slack_user| email_of(slack_user) }
    existing = User.where(email: emails).index_by(&:email)
    member_ids = @organization.organization_memberships.pluck(:user_id).to_set

    slack_users.each do |slack_user|
      slack_id = slack_user["id"].to_s
      name = display_name(slack_user)
      @names_by_slack_id[slack_id] = name
      if slack_user["is_bot"] || slack_user["is_app_user"] || slack_id == SLACKBOT_ID
        @bot_names[slack_id] = name
        bot_id = slack_user.dig("profile", "bot_id")
        @bot_names[bot_id] = name if bot_id.present?
        next
      end

      email = email_of(slack_user)
      user = nil
      unless slack_user["deleted"] || email.nil?
        user = existing[email]
        if user
          @users_reused += 1
        else
          user = build_imported_user(name: name, email: email)
          user.persisted? ? @created_users << user : user = nil
        end
      end
      # Deleted, no email, or an email or name Parletto can't take
      unless user
        @archived_names[slack_id] = name
        next
      end

      if member_ids.add?(user.id)
        @organization.organization_memberships.create!(user: user, role: "member")
      end
      @users_by_slack_id[slack_id] = user
    end
    @archived_existing = User.where(email: @archived_names.keys.map { |slack_id| archived_email(slack_id) }).index_by(&:email)
    @archived_reused = @archived_existing.size
  end

  def email_of(slack_user)
    slack_user.dig("profile", "email").to_s.strip.downcase.presence
  end

  def display_name(slack_user)
    profile = slack_user["profile"] || {}
    [ slack_user["real_name"], profile["real_name"], profile["display_name"], slack_user["name"] ]
      .map { |candidate| candidate.to_s.squish }.find { |candidate| candidate.length >= 2 } || "Slack user"
  end

  # The archived account of a deleted Slack user or one without an email, or nil
  # when the export has no name for +slack_id+
  def archived_user(slack_id)
    return @archived_by_slack_id[slack_id] if @archived_by_slack_id.key?(slack_id)

    name = @archived_names[slack_id]
    return unless name

    email = archived_email(slack_id)
    user = @archived_existing[email]
    if user.nil? && (user = User.find_by(email: email))
      @archived_reused += 1
    elsif user.nil?
      user = find_or_create_placeholder(name: name.truncate(50, omission: ""), email: email)
      @archived_created += 1
    end
    @archived_by_slack_id[slack_id] = user
  end

  def archived_email(slack_id)
    "slack-#{@organization.id}-#{slack_id.downcase.gsub(/[^a-z0-9]/, "")}@parletto.invalid"
  end

  def placeholder
    @placeholder ||= find_or_create_placeholder(name: PLACEHOLDER_NAME, email: placeholder_email)
  end

  def placeholder_email
    "slack-import-#{@organization.id}@parletto.invalid"
  end

  # [user, app_name] for a message. Bots post as app messages: the
  # placeholder's, shown under the bot's name.
  def author_for(entry)
    slack_id = entry["user"].to_s
    if entry["subtype"] == "bot_message" || @bot_names.key?(slack_id) || (slack_id.empty? && entry["bot_id"].present?)
      name = entry["username"].presence || entry.dig("bot_profile", "name").presence ||
        @bot_names[slack_id] || @bot_names[entry["bot_id"].to_s] || "Slack bot"
      return [ placeholder, name.to_s.squish.truncate(100) ]
    end

    user = @users_by_slack_id[slack_id] || archived_user(slack_id)
    if user.nil? && slack_id.present? && (name = profile_name(entry["user_profile"]))
      # Someone missing from users.json, e.g. from another workspace through
      # Slack Connect, whose message carries their profile
      @archived_names[slack_id] = @names_by_slack_id[slack_id] = name
      user = archived_user(slack_id)
    end
    unless user
      @counts[:unknown_authors] += 1
      user = placeholder
    end
    [ user, nil ]
  end

  def profile_name(profile)
    return unless profile.is_a?(Hash)

    [ profile["real_name"], profile["display_name"], profile["name"] ]
      .map { |candidate| candidate.to_s.squish }.find { |candidate| candidate.length >= 2 }
  end

  def import_channel(slack_channel)
    name = slack_channel["name"].to_s
    channel = nil
    ActiveRecord::Base.transaction(requires_new: true) do
      channel = find_or_create_channel(slack_channel)
      add_channel_members(channel, slack_channel["members"])
      import_messages(channel, read_channel_messages(name))
    end
    mark_read(channel)
  rescue Error, ActiveRecord::RecordInvalid, ActiveRecord::RecordNotUnique => e
    @channel_errors[name] = e.message
    forget_rolled_back_users
  end

  # Accounts first created in a channel that was rolled back are gone again
  def forget_rolled_back_users
    @placeholder = nil if @placeholder&.new_record?
    @archived_by_slack_id.delete_if do |_, user|
      next false unless user.new_record?

      @archived_created -= 1
      true
    end
  end

  def find_or_create_channel(slack_channel)
    name = slack_channel["name"].to_s.squish
    existing = @organization.channels.not_deleted.where.not(kind: :dm).find_by("LOWER(name) = LOWER(?)", name)
    if existing
      @channels_reused += 1
      return existing
    end

    description = slack_channel.dig("purpose", "value").to_s.squish.truncate(250).presence
    channel = @organization.channels.create!(
      name: name,
      kind: :public_channel,
      description: description,
      archived_at: slack_channel["is_archived"] ? Time.current : nil
    )
    @channels_created += 1
    channel
  end

  def add_channel_members(channel, slack_ids)
    member_ids = channel.channel_memberships.pluck(:user_id).to_set
    Array(slack_ids).each do |slack_id|
      user = @users_by_slack_id[slack_id]
      ChannelMembership.create!(channel: channel, user: user) if user && member_ids.add?(user.id)
    end
  end

  def read_channel_messages(name)
    dir = @path.join(name)
    return [] unless dir.directory?

    dir.glob("*.json").sort.flat_map do |file|
      entries = JSON.parse(file.read)
      raise Error, "#{file} is not a list of messages" unless entries.is_a?(Array) && entries.all?(Hash)
      entries
    rescue JSON::ParserError => e
      raise Error, "#{file} is not valid JSON: #{e.message.lines.first&.strip}"
    end.sort_by { |entry| entry["ts"].to_s.to_r }
  end

  def import_messages(channel, entries)
    by_ts = channel.messages.where.not(import_ref: nil).pluck(:import_ref, :id, :thread_root_id, :user_id)
      .to_h { |ref, id, root_id, user_id| [ ref, Imported.new(id, root_id.nil?, user_id) ] }
    # Only imported roots get new replies. Ids inline, as in mark_read.
    @participations = by_ts.values.select(&:root).map(&:id).each_slice(1000).flat_map do |root_ids|
      ThreadParticipation.where(root_message_id: root_ids).pluck(:user_id, :root_message_id)
    end.to_set
    @new_participations = []

    entries.each do |entry|
      next unless importable?(entry)

      ts = entry["ts"].to_s
      @counts[:pins] += 1 if entry["pinned_to"].present?
      if by_ts.key?(ts)
        @messages_reused += 1
        next
      end

      root = nil
      thread_ts = entry["thread_ts"].to_s
      if thread_ts.present? && thread_ts != ts
        root = by_ts[thread_ts]
        root = nil unless root&.root
      end
      parentless = thread_ts.present? && thread_ts != ts && root.nil?

      imported = create_message(channel, entry, root, parentless)
      by_ts[ts] = imported if imported
    end
    # A mention may have made some of them meanwhile; those are left out
    ThreadParticipation.insert_all(@new_participations) if @new_participations.any?
  end

  def importable?(entry)
    subtype = entry["subtype"]
    reason =
      if entry["type"] != "message" || entry["ts"].blank? then :non_messages
      elsif SKIPPED_SUBTYPES.key?(subtype) then SKIPPED_SUBTYPES[subtype]
      elsif entry["text"].to_s.strip == DELETED_TEXT && entry["user"].to_s == SLACKBOT_ID then :deleted_messages
      elsif entry["text"].to_s.strip == DELETED_TEXT && entry["hidden"] then :deleted_messages
      end
    if reason
      @counts[reason] += 1
      return false
    end
    unless IMPORTED_SUBTYPES.include?(subtype)
      @other_subtypes[subtype] += 1
      return false
    end
    true
  end

  def create_message(channel, entry, root, parentless)
    author, app_name = author_for(entry)
    html = message_html(entry)
    if html.nil?
      @counts[:empty_messages] += 1
      return
    end
    if parentless
      html = PARENTLESS_NOTE + html
      @counts[:parentless_replies] += 1
    end

    ts = entry["ts"].to_s
    time = slack_time(ts)
    edited_at = entry.dig("edited", "ts").presence&.then { |edited| slack_time(edited) }
    broadcast = root.present? && entry["subtype"].in?(%w[thread_broadcast reply_broadcast])
    message = channel.messages.new(user: author, app_name: app_name, thread_root_id: root&.id, also_in_channel: broadcast,
                                   content: html, import_ref: ts, created_at: time, updated_at: edited_at || time,
                                   edited_at: edited_at, imported: true)
    unless message.save
      @counts[:unstorable] += 1
      return
    end

    if html.include?("text/x-mention")
      MentionParserService.parse_and_create(message: message, organization: @organization, sender_user: author, audit: false)
      # A mention makes the mentioned follow the thread
      @participations.merge(ThreadParticipation.where(root_message_id: root&.id || message.id).pluck(:user_id, :root_message_id))
    end
    participate(author.id, root&.id || message.id)
    participate(root.user_id, root.id) if root
    @replies += 1 if root
    @messages += 1
    import_reactions(message, entry["reactions"])
    Imported.new(message.id, root.nil?, author.id)
  end

  def participate(user_id, root_id)
    @new_participations << { user_id: user_id, root_message_id: root_id } if @participations.add?([ user_id, root_id ])
  end

  def slack_time(ts)
    Time.zone.at(ts.to_s.to_r)
  end

  # The text, then a line per file. A bot message with no text of its own
  # shows its attachments' text.
  def message_html(entry)
    text = entry["text"].to_s
    text = attachments_text(entry["attachments"]) if text.strip.empty?
    parts = [ Mrkdwn.to_html(text, @mrkdwn) ]
    files = entry["files"] || [ entry["file"] ].compact
    Array(files).each do |file|
      next unless file.is_a?(Hash)

      parts << file_html(file)
      @counts[:files] += 1
    end
    parts.compact.join.presence
  end

  def attachments_text(attachments)
    Array(attachments).filter_map do |attachment|
      next unless attachment.is_a?(Hash)

      [ attachment["pretext"], attachment["title"], attachment["text"] ].map(&:to_s).compact_blank.join("\n").presence ||
        attachment["fallback"].to_s.presence
    end.join("\n")
  end

  # A Slack file as a line of text. The export holds only links to the files
  # (url_private needs a token of the workspace), so nothing is downloaded.
  # A later download pass would replace this line with an attachment: the
  # line, its message's import_ref and the file's id are all it needs.
  def file_html(file)
    name = (file["name"].presence || file["title"].presence)&.to_s&.squish
    url = file["url_external"].to_s if file["mode"] == "external" || file["is_external"]
    if url&.match?(%r{\Ahttps?://}i)
      %(<div>📎 <a href="#{ERB::Util.html_escape(url)}">#{ERB::Util.html_escape(name || url)}</a></div>)
    elsif name
      "<div>📎 #{ERB::Util.html_escape(name)} (not imported: Slack file)</div>"
    else
      # mode "tombstone" (deleted) or "hidden_by_limit" (beyond a free plan's history)
      "<div>📎 A file (not imported: deleted or hidden in Slack)</div>"
    end
  end

  def import_reactions(message, slack_reactions)
    seen = Set.new
    rows = []
    Array(slack_reactions).each do |slack_reaction|
      next unless slack_reaction.is_a?(Hash)

      emoji = Emoji[slack_reaction["name"]]
      slack_ids = Array(slack_reaction["users"])
      unless emoji
        @counts[:unknown_emoji] += slack_ids.size
        next
      end

      slack_ids.each do |slack_id|
        user = @users_by_slack_id[slack_id] || archived_user(slack_id.to_s)
        unless user
          @counts[:unknown_reactors] += 1
          next
        end
        # "+1" and "thumbsup" are the same emoji
        next unless seen.add?([ user.id, emoji ])

        rows << { message_id: message.id, user_id: user.id, emoji: emoji, created_at: message.created_at, updated_at: message.created_at }
      end
    end
    Reaction.insert_all(rows) if rows.any?
    @reactions += rows.size
  end
end
