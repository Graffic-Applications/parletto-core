# Imports a Slack workspace export (users.json, channels.json and one folder
# of YYYY-MM-DD.json files per channel), as the zip Slack downloads or the
# folder it unzips to, into an existing organization. Run by the operator
# with `parletto:import:slack`.
# docs/slack-import.md lists what is imported and skipped, in the wording of
# COUNTERS, which the summary prints.
#
# Slack users with an email become (or are matched to) Parletto users and
# organization members. Deleted Slack users and users without an email post
# under an archived account of their own (their name, no sign-in, not a
# member). Bots post as app messages under their name, and anyone the export
# has no name for as one "Slack import" placeholder per organization. Public
# channels are imported; private channels (groups.json) as private channels
# with only their members who became organization members, never into a
# public channel; and DMs and group DMs (dms.json, mpims.json) between
# members: onto their DM with exactly those people, a DM with oneself onto the
# person's self-DM.
#
# Running it again with the same export creates nothing new: each imported
# message stores its Slack `ts` in messages.import_ref, unique per channel,
# and each channel, private ones too, its Slack id in channels.import_ref. A
# DM is found again by its members.
#
# What makes the whole export unusable (see Archive, and a missing or empty
# users.json or channels.json) raises Error before anything is written. What
# spoils one part of it (a day file that is not JSON, an unknown user, a
# message Parletto can't store) is skipped and counted in the summary.
#
# The import commits as it goes, in transactions of BATCH_SECONDS at most:
# with SQLite, a transaction holds the one write lock until it ends, so people
# chatting meanwhile would wait for, or fail on, one long transaction
# (PCORE-509). Each message commits with its reactions, mentions and thread
# participations, so an error midway leaves whole messages, and the next run
# adds the rest without doubles (import_ref). A channel Parletto can't create
# is rolled back on its own; one that fails partway keeps what it committed.
# Both are named in the summary and the import goes on. A dry run does it all
# in one transaction and rolls it back at the end; with SQLite, on a copy of
# the database in a temporary folder, so that its transaction keeps nobody
# from writing (PCORE-513). Nothing else is written to disk but the temporary
# folder a zip is unzipped into, and, with copy_files, the files copied.
#
# With copy_files (SLACK_IMPORT_FILES=1), the files uploaded to Slack are
# downloaded (FileCopy) and attached to their messages, between writes: a
# message with files to copy starts a write of its own, after its downloads.
# A re-run adds the files missing from messages imported before, found by
# their Slack file id.
#
# Messages are created directly rather than through MessageCreationService, so
# nobody is notified and no link previews are fetched; messages pinned in Slack
# are pinned without a broadcast or a "pinned" line. Mentions of people still
# go through MentionParserService. The existing ts, members and thread
# participants of a channel are loaded once, so the queries grow with the
# messages created, not with the channel's size. Imported channels end up read
# for everyone.
class SlackImport
  include ImportSupport

  class Error < StandardError; end

  PLACEHOLDER_NAME = "Slack import".freeze
  # Added to a private channel's name when a public channel has it, so its
  # messages never land where the whole organization reads them
  PRIVATE_SUFFIX = "-private".freeze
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
    bad_day_files: "Skipped day files that are empty or not valid JSON (each is named below)",
    invalid_encoding: "Files with text that is not valid UTF-8 (unreadable characters replaced with \u{FFFD})",
    non_messages: "Skipped entries that are not messages",
    unknown_emoji: "Skipped reactions with an emoji Parletto has no mapping for",
    unknown_reactors: "Skipped reactions by bots or people not in users.json",
    renamed_private: "Private channels renamed with #{PRIVATE_SUFFIX} (a public channel has their name)",
    memberless_private: "Skipped private channels with nobody who became a member",
    unmapped_dms: "Skipped DMs and group DMs with someone who is not a member (deleted, a bot, no email or not in users.json)",
    empty_dms: "Skipped DMs and group DMs with no folder of messages in the export",
    deleted_channels: "Skipped channels deleted in Slack",
    unreadable_entries: "Skipped entries in users.json, channels.json, groups.json, dms.json or mpims.json with no id or name",
    missing_folders: "Channels with no folder of messages in the export (no messages imported)",
    unlisted_folders: "Folders not listed in channels.json (not imported)"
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
  # Private channels, in the exports that have them
  PRIVATE_FILE = "groups.json".freeze
  # DMs and group DMs, in the exports that have them
  DM_FILES = %w[dms.json mpims.json].freeze
  # Slack timestamps: seconds, then microseconds
  TS_FORMAT = /\A\d{1,12}(\.\d{1,9})?\z/
  UTF8_BOM = "\xEF\xBB\xBF".b
  UTF16_BOMS = { "\xFF\xFE".b => Encoding::UTF_16LE, "\xFE\xFF".b => Encoding::UTF_16BE }.freeze
  # How long one write transaction runs before it commits, in seconds. Someone
  # posting meanwhile on SQLite waits about that long at most.
  BATCH_SECONDS = 0.1
  # The pause after each commit, so that someone waiting for SQLite's write
  # lock (they retry every millisecond) gets it before the next batch does
  BATCH_PAUSE = 0.01
  # The connection a dry run on SQLite uses, to its copy of the database, and
  # the name of its database config
  DRY_RUN_SHARD = :slack_import_dry_run

  # What import_messages keeps of a message for the replies after it
  Imported = Struct.new(:id, :root, :user_id)

  attr_reader :created_users, :users_reused, :archived_created, :archived_reused, :channels_created,
              :channels_already_imported, :channels_reused, :private_created, :private_already_imported,
              :private_reused, :dms_created, :dms_reused, :messages, :replies,
              :messages_reused, :reactions, :pins, :files_copied,
              :files_already_copied, :files_to_copy, :files_not_copied, :counts, :other_subtypes, :channel_errors, :file_errors, :list_errors

  # +copy_files+ copies the files uploaded to Slack into Parletto (FileCopy);
  # +file_copy+ is the FileCopy to use, for tests
  def initialize(organization:, path:, dry_run: false, max_bytes: Archive.max_bytes, batch_seconds: BATCH_SECONDS,
                 batch_pause: BATCH_PAUSE, copy_files: false, file_copy: nil)
    @organization = organization
    @file_copy = file_copy || (FileCopy.new(organization: organization) if copy_files)
    @source = path.to_s
    @dry_run = dry_run
    @max_bytes = max_bytes
    @batch_seconds = batch_seconds
    @batch_pause = batch_pause
    @saved = false
    @created_users = []
    @users_reused = 0
    @archived_created = 0
    @archived_reused = 0
    @channels_created = 0
    @channels_already_imported = 0
    @channels_reused = 0
    @private_created = 0
    @private_already_imported = 0
    @private_reused = 0
    @dms_created = 0
    @dms_reused = 0
    @messages = 0
    @replies = 0
    @messages_reused = 0
    @reactions = 0
    @pins = 0
    @files_copied = 0
    @files_already_copied = 0
    @files_to_copy = 0
    # Files FileCopy could not copy: reason => count
    @files_not_copied = Hash.new(0)
    @counts = Hash.new(0)
    @other_subtypes = Hash.new(0)
    @channel_errors = {}
    # Channels that failed after committing some messages: name => messages saved
    @channels_stopped = {}
    # How the summary names each DM and private channel: "the DM between
    # Olive and Ben", "private channel #plans"
    @full_labels = Set.new
    @file_errors = {}
    # groups.json, dms.json or mpims.json that can't be read: file => reason
    @list_errors = {}
  end

  def run
    Archive.open(@source, max_bytes: @max_bytes) do |root|
      @path = root
      slack_users = read_entries("users.json", "users")
      slack_channels = read_entries("channels.json", "channels")
      @private_folders = Set.new
      slack_groups, slack_dms = read_private_lists
      count_unlisted_folders(slack_channels)
      if @dry_run
        on_scratch_copy do
          ActiveRecord::Base.transaction do
            import(slack_users, slack_channels, slack_groups, slack_dms)
            raise ActiveRecord::Rollback
          end
        end
      else
        # One members refetch for the import, not one per membership
        MembershipBroadcast.batch { import(slack_users, slack_channels, slack_groups, slack_dms) }
      end
    end
    self
  rescue Error
    raise
  rescue StandardError => e
    where = @current_channel ? " in #{@current_channel}" : ""
    unless saved_anything?
      raise Error, "The import stopped#{where} on an unexpected error, and nothing was saved: #{e.class}: #{e.message}"
    end

    # The summary counts what was committed
    restore_channel_tallies(@committed)
    forget_rolled_back_users
    raise Error, "The import stopped#{where} on an unexpected error: #{e.class}: #{e.message}. What it imported " \
                 "before the error is saved, as the summary shows. Run it again to import the rest: nothing is imported twice."
  end

  def dry_run?
    @dry_run
  end

  # Whether a real run committed anything. An error midway leaves it in place.
  def saved_anything?
    @saved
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
    lines << "Channels: #{@channels_created} created, #{@channels_already_imported} already imported, " \
             "#{@channels_reused} matched to an existing channel by name"
    if (@private_created + @private_already_imported + @private_reused).positive?
      lines << "Private channels: #{@private_created} created, #{@private_already_imported} already imported, " \
               "#{@private_reused} matched to an existing private channel by name"
    end
    if (@dms_created + @dms_reused).positive?
      lines << "DMs and group DMs: #{@dms_created} created, #{@dms_reused} already there"
    end
    lines << "Messages: #{@messages} imported (#{@replies} of them thread replies), #{@messages_reused} already imported"
    lines << "Reactions: #{@reactions}"
    lines << "Pins: #{@pins}"
    if @file_copy && @dry_run
      lines << "Files to copy (a dry run downloads nothing): #{@files_to_copy}"
    elsif @file_copy
      lines << "Files copied: #{@files_copied}, #{@files_already_copied} already copied"
    end
    if @files_not_copied.any?
      reasons = @files_not_copied.sort_by { |reason, count| [ -count, reason ] }
        .map { |reason, count| "#{count} #{FileCopy::REASONS.fetch(reason)}" }
      lines << "Files not copied (a line with the file name and the reason instead): " \
               "#{@files_not_copied.values.sum} (#{reasons.join(", ")})"
    end
    lines << "Nothing new: everything in this export was imported before." if nothing_new?
    COUNTERS.each { |key, label| lines << "#{label}: #{@counts[key]}" if @counts[key].positive? }
    @other_subtypes.sort.each { |subtype, count| lines << "Skipped other message types (#{subtype}): #{count}" }
    @list_errors.each { |file, error| lines << "File #{file} skipped: #{error}" }
    @file_errors.each { |file, error| lines << "Day file #{file} skipped: #{error}" }
    @channel_errors.each do |label, error|
      subject = @full_labels.include?(label) ? label.upcase_first : "Channel ##{label}"
      lines << if @channels_stopped.key?(label)
        "#{subject} stopped partway, with #{@channels_stopped[label]} of its messages saved: #{error}. Run the import again to add the rest."
      else
        "#{subject} not imported: #{error}"
      end
    end
    if @created_users.any?
      lines << "Created users (send them an invitation or a link from bin/rails parletto:reset_password EMAIL=...):"
      @created_users.each { |user| lines << "  #{user.name} <#{user.email}>" }
    end
    lines.join("\n")
  end

  def nothing_new?
    @created_users.empty? && @archived_created.zero? && @channels_created.zero? && @private_created.zero? &&
      @dms_created.zero? && @messages.zero? && @reactions.zero? && @pins.zero? && @files_copied.zero? &&
      @messages_reused.positive?
  end

  private

  def import(slack_users, slack_channels, slack_groups, slack_dms)
    # Hashing a password takes a quarter of a second with production's bcrypt
    # cost, too long to do inside a transaction for each new account
    new_users = build_new_users(slack_users)
    write { import_users(slack_users, new_users) }
    @channel_names_by_id = slack_channels.to_h { |slack_channel| [ slack_channel["id"], slack_channel["name"] ] }
    @mrkdwn = Mrkdwn::Context.new(users_by_slack_id: @users_by_slack_id, names_by_slack_id: @names_by_slack_id,
                                  channel_names_by_id: @channel_names_by_id)
    slack_channels.each { |slack_channel| import_channel(slack_channel) }
    slack_groups.each { |slack_group| import_private_channel(slack_group) }
    slack_dms.each { |slack_dm| import_dm(slack_dm) }
    @current_channel = nil
  end

  # The entries of users.json or channels.json with an id and, for channels,
  # a name. None at all stops the import.
  def read_entries(relative, what)
    entries = read_json(relative)
    usable = entries.select do |entry|
      next false unless entry.is_a?(Hash) && entry["id"].is_a?(String) && entry["id"].present?
      next true if relative == "users.json"
      next false unless entry["name"].is_a?(String) && safe_folder_name?(entry["name"])

      # Not in the exports Slack makes today, but in some older ones
      if entry["is_deleted"]
        @counts[:deleted_channels] += 1
        next false
      end
      true
    end
    unreadable = entries.size - usable.size - (relative == "channels.json" ? @counts[:deleted_channels] : 0)
    @counts[:unreadable_entries] += unreadable if unreadable.positive?
    raise Error, "#{relative} in #{@source} lists no #{what}, so there is nothing to import." if usable.empty?

    usable
  end

  def read_json(relative)
    file = @path.join(relative)
    unless file.file?
      raise Error, "#{@source} has no #{relative}, so it is not a complete Slack export. " \
                   "Pass the zip from Slack's Import/Export Data page, or the folder it unzips to."
    end

    entries = parse_json(file)
    raise Error, "#{relative} in #{@source} is not a list, as it is in a Slack export." unless entries.is_a?(Array)
    entries
  rescue JSON::ParserError => e
    raise Error, "#{relative} in #{@source} is not valid JSON (#{e.message}). Download the export from Slack again."
  end

  # The JSON in +file+, whatever byte order mark it starts with. Text that is
  # not valid UTF-8 keeps what can be read, and is counted.
  def parse_json(file)
    data = file.binread
    if (encoding = UTF16_BOMS[data.byteslice(0, 2)])
      text = data.byteslice(2..).force_encoding(encoding).encode(Encoding::UTF_8, invalid: :replace, undef: :replace)
    else
      text = data.delete_prefix(UTF8_BOM).force_encoding(Encoding::UTF_8)
    end
    unless text.valid_encoding?
      text = text.scrub
      @counts[:invalid_encoding] += 1
    end
    raise JSON::ParserError, "the file is empty" if text.strip.empty?

    JSON.parse(text)
  rescue JSON::ParserError => e
    # The parser's first line, without the rest of the file it quotes
    raise JSON::ParserError, e.message.lines.first.to_s.strip.truncate(120)
  end

  # [private channels, DMs and group DMs]: the entries of groups.json, and of
  # dms.json and mpims.json. Older exports list group DMs in groups.json too
  # (is_mpim); those join the DMs, once.
  def read_private_lists
    groups = read_list(PRIVATE_FILE)
    dms = DM_FILES.flat_map { |relative| read_list(relative) }
    dm_ids = dms.to_set { |dm| dm["id"] }
    group_dms, groups = groups.partition { |group| group["is_mpim"] }
    [ groups, dms + group_dms.reject { |group_dm| dm_ids.include?(group_dm["id"]) } ]
  end

  # The entries of +relative+ with an id (and, for private channels, a
  # name), each with the folder of its messages ("folder", nil when the
  # export has none): a channel's or group DM's is named after it, a DM's
  # after its id. A file that can't be read is named in the summary, and the
  # rest is imported.
  def read_list(relative)
    return [] unless @path.join(relative).file?

    entries = parse_json(@path.join(relative))
    return skip_list_file(relative, "not a list") unless entries.is_a?(Array)

    entries.filter_map do |entry|
      unless entry.is_a?(Hash) && entry["id"].is_a?(String) && entry["id"].present? &&
             (relative != PRIVATE_FILE || (entry["name"].is_a?(String) && safe_folder_name?(entry["name"])))
        @counts[:unreadable_entries] += 1
        next
      end

      names = [ entry["name"], entry["id"] ].select { |name| name.is_a?(String) && safe_folder_name?(name) }
      @private_folders.merge(names)
      if entry["is_deleted"]
        @counts[:deleted_channels] += 1
        next
      end
      entry.merge("folder" => names.find { |name| @path.join(name).directory? })
    end
  rescue JSON::ParserError => e
    skip_list_file(relative, e.message == "the file is empty" ? "the file is empty" : "not valid JSON (#{e.message})")
  end

  def skip_list_file(relative, reason)
    @list_errors[relative] = reason
    []
  end

  def count_unlisted_folders(slack_channels)
    listed = slack_channels.map { |slack_channel| slack_channel["name"] }.to_set
    unlisted = @path.children.count do |child|
      name = child.basename.to_s
      child.directory? && !name.start_with?(".", "__MACOSX") && !listed.include?(name) && !@private_folders.include?(name)
    end
    @counts[:unlisted_folders] += unlisted if unlisted.positive?
  end

  # Slack channel names never hold a slash, so one that does is not taken
  # for a folder in the export
  def safe_folder_name?(name)
    name.present? && !name.match?(%r{[/\\\0]}) && !name.in?(%w[. ..])
  end

  # +keys+ into nested hashes; nil where one of them is not a hash
  def dig(value, *keys)
    keys.each do |key|
      return unless value.is_a?(Hash)

      value = value[key]
    end
    value
  end

  # Maps every Slack user id with an email to a member of the organization.
  # The rest are remembered by name: bots for their app messages, deleted
  # users and users without an email for an archived account, created when
  # they first post or react. +new_users+ are the unsaved accounts of
  # build_new_users.
  def import_users(slack_users, new_users)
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
      if bot?(slack_user)
        @bot_names[slack_id] = name
        bot_id = dig(slack_user, "profile", "bot_id").to_s
        @bot_names[bot_id] = name if bot_id.present?
        next
      end

      email = email_of(slack_user)
      user = nil
      unless slack_user["deleted"] || email.nil?
        user = existing[email]
        if user
          @users_reused += 1
        elsif (user = new_users[slack_id])&.save
          @created_users << user
        else
          user = nil
        end
      end
      # Deleted, no email, or an email or name Parletto can't take
      unless user
        @archived_names[slack_id] = name
        next
      end

      if member_ids.add?(user.id)
        check_membership_policy(user)
        @organization.organization_memberships.create!(user: user, role: "member")
      end
      @users_by_slack_id[slack_id] = user
    end
    @archived_existing = User.where(email: @archived_names.keys.map { |slack_id| archived_email(slack_id) }).index_by(&:email)
    @archived_reused = @archived_existing.size
  end

  # A host's MembershipPolicy (a seat cap) stops the import at the first
  # person it refuses; the people added before stay
  def check_membership_policy(user)
    decision = MembershipPolicy.can_add_member?(@organization, user)
    return if decision.allowed?

    raise Error, "The import stopped adding #{user.email} to the organization: #{decision.reason} " \
                 "The people added before are kept; run it again once the organization can take more."
  end

  # The accounts import_users creates, by Slack id: members with an email no
  # Parletto account has yet. Unsaved, their passwords already hashed.
  def build_new_users(slack_users)
    emails = slack_users.filter_map { |slack_user| email_of(slack_user) }
    existing = User.where(email: emails).pluck(:email).to_set
    slack_users.each_with_object({}) do |slack_user, users|
      email = email_of(slack_user)
      next if bot?(slack_user) || slack_user["deleted"] || email.nil? || existing.include?(email)

      users[slack_user["id"].to_s] = new_imported_user(name: display_name(slack_user), email: email)
    end
  end

  def bot?(slack_user)
    slack_user["is_bot"] || slack_user["is_app_user"] || slack_user["id"].to_s == SLACKBOT_ID
  end

  def email_of(slack_user)
    dig(slack_user, "profile", "email").to_s.strip.downcase.presence
  end

  def display_name(slack_user)
    profile = slack_user["profile"].is_a?(Hash) ? slack_user["profile"] : {}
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
      name = entry["username"].presence || dig(entry, "bot_profile", "name").presence ||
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

  # A channel Parletto can't take (a name it rejects, say) is rolled back on
  # its own, counts included, and the import goes on. One that fails later
  # keeps the messages it committed, which are marked read like the rest.
  def import_channel(slack_channel)
    name = slack_channel["name"]
    import_conversation(name, name, slack_channel["id"]) do
      find_or_create_channel(slack_channel).tap { |channel| add_channel_members(channel, slack_channel["members"]) }
    end
  end

  # A DM or group DM between members, onto their DM with exactly those
  # people; one with oneself onto their self-DM. Anyone else in it (deleted,
  # a bot, no email) can't be a member, so it is skipped, as is one with no
  # messages in the export.
  def import_dm(slack_dm)
    slack_ids = Array(slack_dm["members"]).map(&:to_s).uniq
    users = slack_ids.filter_map { |slack_id| @users_by_slack_id[slack_id] }
    if users.empty? || users.size < slack_ids.size
      @counts[:unmapped_dms] += 1
      return
    end
    unless slack_dm["folder"]
      @counts[:empty_dms] += 1
      return
    end

    names = users.map(&:name)
    label = users.one? ? "the self-DM of #{names.first}" : "the #{"group " if users.size > 2}DM between #{names.to_sentence}"
    @full_labels << label
    import_conversation(label, slack_dm["folder"], slack_dm["id"]) { find_or_create_dm(users) }
  end

  # A private channel, with only those of its members who became members of
  # the organization. One with none of them is skipped: nobody could open it.
  def import_private_channel(slack_group)
    users = Array(slack_group["members"]).filter_map { |slack_id| @users_by_slack_id[slack_id.to_s] }
    if users.empty?
      @counts[:memberless_private] += 1
      return
    end

    label = "private channel ##{slack_group["name"]}"
    @full_labels << label
    import_conversation(label, slack_group["folder"] || slack_group["name"], slack_group["id"]) do
      find_or_create_private_channel(slack_group, users).tap do |channel|
        add_channel_members(channel, slack_group["members"])
      end
    end
  end

  # Imports the messages in +folder+ into the channel the block finds or
  # creates. +label+ is a channel's name, or a DM's or private channel's in
  # @full_labels. +slack_id+ is the conversation's, which its pinned messages
  # name in pinned_to.
  def import_conversation(label, folder, slack_id)
    @current_channel = @full_labels.include?(label) ? label : "##{label}"
    @conversation_id = slack_id
    @created_archived = nil
    channel = nil
    messages_before = @messages
    write { channel = yield }
    import_messages(channel, read_channel_messages(folder))
    write do
      mark_read(channel)
      date_archive(channel)
    end
  rescue ActiveRecord::RecordInvalid, ActiveRecord::RecordNotUnique, ActiveRecord::RecordNotSaved => e
    restore_channel_tallies(@committed)
    forget_rolled_back_users
    @channel_errors[label] = e.message
    return unless channel&.persisted?

    write do
      mark_read(channel)
      date_archive(channel)
    end
    @channels_stopped[label] = @messages - messages_before
  end

  # Runs the block on a copy of the database when it is SQLite. A transaction
  # there holds the one write lock until it ends, and a dry run's lasts as long
  # as the import: minutes, in which nobody could send a message. The copy is
  # made by a connection of its own, which sees only what is committed (in
  # tests, the fixtures). PostgreSQL lets others write meanwhile.
  def on_scratch_copy
    db_config = ActiveRecord::Base.connection_db_config
    database = ActiveRecord::Base.with_connection { |connection| connection.raw_connection.filename("main") } if db_config.adapter == "sqlite3"
    return yield if database.blank?

    Dir.mktmpdir("parletto-slack-dry-run") do |dir|
      copy = File.join(dir, "copy.sqlite3")
      SQLite3::Database.new(database, readonly: true) { |db| db.execute("VACUUM INTO ?", [ copy ]) }
      copy_config = ActiveRecord::DatabaseConfigurations::HashConfig.new(
        db_config.env_name, DRY_RUN_SHARD.to_s, db_config.configuration_hash.merge(database: copy)
      )
      handler = ActiveRecord::Base.connection_handler
      handler.establish_connection(copy_config, owner_name: ActiveRecord::Base, shard: DRY_RUN_SHARD)
      begin
        ActiveRecord::Base.connected_to(shard: DRY_RUN_SHARD) { yield }
      ensure
        handler.remove_connection_pool(ActiveRecord::Base.name, role: ActiveRecord.writing_role, shard: DRY_RUN_SHARD)
      end
    end
  end

  # Runs the block in a transaction of its own; in a dry run, in a savepoint
  # of the one rolled back at the end. Remembers the counts it committed.
  def write(&block)
    ActiveRecord::Base.transaction(requires_new: true, &block)
    @committed = channel_tallies
    return forget_dry_run_records if @dry_run

    @saved = true
    sleep(@batch_pause) if @batch_pause.positive?
  end

  # A savepoint hands what it saved to the transaction around it, for that
  # one's commit or rollback callbacks, so a dry run's transaction kept every
  # message and rich text until the end: 1.8 GB at 50,000 messages
  # (PCORE-516). It is rolled back whole, by the database, and nothing uses
  # those records afterwards, so they are let go after each write.
  def forget_dry_run_records
    ActiveRecord::Base.connection.current_transaction.records&.clear
  end

  def monotonic_now
    Process.clock_gettime(Process::CLOCK_MONOTONIC)
  end

  TALLIES = %i[@channels_created @channels_already_imported @channels_reused @private_created @private_already_imported
               @private_reused @dms_created @dms_reused @messages @replies @messages_reused @reactions @pins @files_copied
               @files_already_copied @files_to_copy].freeze

  def channel_tallies
    TALLIES.to_h { |name| [ name, instance_variable_get(name) ] }
      .merge(counts: @counts.dup, other_subtypes: @other_subtypes.dup, file_errors: @file_errors.dup,
             files_not_copied: @files_not_copied.dup)
  end

  def restore_channel_tallies(tallies)
    TALLIES.each { |name| instance_variable_set(name, tallies[name]) }
    @counts = tallies[:counts]
    @other_subtypes = tallies[:other_subtypes]
    @file_errors = tallies[:file_errors]
    @files_not_copied = tallies[:files_not_copied]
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

  # The channel an earlier run made from this Slack channel, even renamed
  # since; else one with its name, which remembers the Slack id from then on
  def find_or_create_channel(slack_channel)
    slack_id = slack_channel["id"]
    channels = @organization.channels.not_deleted.where.not(kind: :dm)
    if (existing = channels.find_by(import_ref: slack_id))
      @channels_already_imported += 1
      return existing
    end

    name = slack_channel["name"].squish
    if (existing = channels.find_by("LOWER(name) = LOWER(?)", name))
      existing.update_column(:import_ref, slack_id) if existing.import_ref.nil?
      @channels_reused += 1
      return existing
    end

    channel = create_channel(slack_channel, name: name, kind: :public_channel)
    @channels_created += 1
    channel
  end

  # The private channel an earlier run made from this Slack one, even renamed
  # since; else a private channel with its name. A public channel with its
  # name never takes the messages: the private channel is made as
  # name-private instead.
  def find_or_create_private_channel(slack_group, users)
    slack_id = slack_group["id"]
    channels = @organization.channels.not_deleted
    if (existing = channels.private_channels.find_by(import_ref: slack_id))
      @private_already_imported += 1
      return existing
    end

    name = slack_group["name"].squish
    taken = channels.non_direct.find_by("LOWER(name) = LOWER(?)", name)
    if taken&.private_channel?
      taken.update_column(:import_ref, slack_id) if taken.import_ref.nil?
      @private_reused += 1
      return taken
    end
    if taken
      name = free_private_name(name)
      @counts[:renamed_private] += 1
    end

    # The Slack creator can manage it, as a channel's creator can in Parletto
    creator = @users_by_slack_id[slack_group["creator"].to_s]
    channel = create_channel(slack_group, name: name, kind: :private_channel,
                                          created_by: users.include?(creator) ? creator : nil)
    @private_created += 1
    channel
  end

  # +name+ with PRIVATE_SUFFIX, and a number when that is taken too
  def free_private_name(name)
    taken = @organization.channels.not_deleted.non_direct.pluck(:name).to_set(&:downcase)
    # Room for the suffix within the 100 characters of a name
    base = name.truncate(88, omission: "")
    candidate = "#{base}#{PRIVATE_SUFFIX}"
    (2..).each do |number|
      return candidate unless taken.include?(candidate.downcase)

      candidate = "#{base}#{PRIVATE_SUFFIX}-#{number}"
    end
  end

  # The Slack purpose becomes the description, or the topic when it has no
  # purpose: a Parletto channel has the one
  def create_channel(slack_channel, name:, kind:, created_by: nil)
    description = [ dig(slack_channel, "purpose", "value"), dig(slack_channel, "topic", "value") ]
      .map { |text| text.to_s.squish.truncate(250) }.find(&:present?)
    channel = @organization.channels.create!(
      name: name,
      kind: kind,
      description: description,
      archived_at: slack_channel["is_archived"] ? Time.current : nil,
      import_ref: slack_channel["id"],
      created_by: created_by
    )
    @created_archived = slack_channel if channel.archived?
    # Or the organization keeps each channel, and the channel its messages
    @organization.channels.reset
    channel
  end

  # A channel this run created archived, archived until its messages are in
  # so it never shows as live, is then archived as of its last message, or
  # of its creation in Slack when it has none: the export doesn't say when it
  # was archived. A channel an earlier run made, or one that existed, keeps
  # its archived state.
  def date_archive(channel)
    return unless @created_archived

    created = Integer(@created_archived["created"], exception: false)
    time = channel.messages.maximum(:created_at) || (Time.zone.at(created) if created&.positive?)
    channel.update_column(:archived_at, time) if time
  end

  def find_or_create_dm(users)
    channel = if users.one?
      Channel.find_or_create_self_dm(users.first.id, @organization).tap { |dm| users.first.ensure_membership_in(dm) }
    else
      Channel.find_or_create_dm(users.map(&:id), @organization)
    end
    raise ActiveRecord::RecordNotSaved, "Parletto could not create the DM" unless channel

    # Or the organization keeps each DM it built
    @organization.channels.reset
    if channel.previously_new_record?
      @dms_created += 1
    else
      @dms_reused += 1
    end
    channel
  end

  def add_channel_members(channel, slack_ids)
    member_ids = channel.channel_memberships.pluck(:user_id).to_set
    Array(slack_ids).each do |slack_id|
      user = @users_by_slack_id[slack_id]
      ChannelMembership.create!(channel: channel, user: user) if user && member_ids.add?(user.id)
    end
  end

  # The channel's messages in Slack time. A day file that can't be read is
  # skipped and named in the summary; entries that are not objects are
  # counted as not messages.
  def read_channel_messages(name)
    dir = @path.join(name)
    # A folder linked to somewhere outside the export is not read
    unless dir.directory? && dir.realpath.to_s.start_with?("#{@path.realpath}/")
      @counts[:missing_folders] += 1
      return []
    end

    entries = dir.glob("*.json").sort.flat_map do |file|
      list = parse_json(file)
      next list if list.is_a?(Array)

      skip_day_file(name, file, "not a list of messages")
    rescue JSON::ParserError => e
      skip_day_file(name, file, e.message == "the file is empty" ? "the file is empty" : "not valid JSON (#{e.message})")
    end
    messages, others = entries.partition { |entry| entry.is_a?(Hash) }
    @counts[:non_messages] += others.size if others.any?
    messages.sort_by { |entry| entry["ts"].to_s[TS_FORMAT].to_s.to_r }
  end

  def skip_day_file(name, file, reason)
    @counts[:bad_day_files] += 1
    @file_errors["#{name}/#{file.basename}"] = reason
    []
  end

  def import_messages(channel, entries)
    by_ts = channel.messages.where.not(import_ref: nil).pluck(:import_ref, :id, :thread_root_id, :user_id)
      .to_h { |ref, id, root_id, user_id| [ ref, Imported.new(id, root_id.nil?, user_id) ] }
    # Only imported roots get new replies. Ids inline, as in mark_read.
    @participations = by_ts.values.select(&:root).map(&:id).each_slice(1000).flat_map do |root_ids|
      ThreadParticipation.where(root_message_id: root_ids).pluck(:user_id, :root_message_id)
    end.to_set
    @new_participations = []
    # Who can pin there
    @member_ids = channel.channel_memberships.pluck(:user_id).to_set

    # A batch of messages per transaction, committed every BATCH_SECONDS. A
    # message with files to copy starts a batch of its own, its files
    # downloaded before it, so no download holds the write lock.
    index = 0
    while index < entries.size
      first = index
      copies = prepare_files(entries[first], by_ts)
      begin
        write do
          started = monotonic_now
          loop do
            import_entry(channel, entries[index], by_ts, (copies if index == first))
            index += 1
            break if index == entries.size || monotonic_now - started >= @batch_seconds ||
              files_to_copy?(entries[index])
          end
          # A mention may have made some of them meanwhile; those are left out
          ThreadParticipation.insert_all(@new_participations) if @new_participations.any?
          @new_participations = []
        end
      rescue StandardError
        discard_copies(copies)
        raise
      end
      # channel.messages.new keeps every message it built, with its rich text:
      # 1.9 GB at 50,000 messages until PCORE-509
      channel.messages.reset
    end
  end

  # +copies+ are the entry's files prepare_files copied
  def import_entry(channel, entry, by_ts, copies = nil)
    return unless importable?(entry)

    ts = entry["ts"].to_s
    if by_ts.key?(ts)
      @messages_reused += 1
      add_files(by_ts[ts].id, entry, copies) if copies.present?
      return
    end

    root = nil
    thread_ts = entry["thread_ts"].to_s
    if thread_ts.present? && thread_ts != ts
      root = by_ts[thread_ts]
      root = nil unless root&.root
    end
    parentless = thread_ts.present? && thread_ts != ts && root.nil?

    imported = create_message(channel, entry, root, parentless, copies)
    by_ts[ts] = imported if imported
    # A pinned message Parletto could not store
    @counts[:pins] += 1 if imported.nil? && entry["pinned_to"].present?
  end

  def importable?(entry)
    reason = skip_reason(entry)
    return true unless reason

    if reason == :other_subtype
      @other_subtypes[entry["subtype"]] += 1
    else
      @counts[reason] += 1
    end
    false
  end

  # Why an entry is not imported: a COUNTERS key, :other_subtype, or nil
  def skip_reason(entry)
    subtype = entry["subtype"]
    if entry["type"] != "message" || !entry["ts"].to_s.match?(TS_FORMAT) then :non_messages
    elsif SKIPPED_SUBTYPES.key?(subtype) then SKIPPED_SUBTYPES[subtype]
    elsif entry["text"].to_s.strip == DELETED_TEXT && entry["user"].to_s == SLACKBOT_ID then :deleted_messages
    elsif entry["text"].to_s.strip == DELETED_TEXT && entry["hidden"] then :deleted_messages
    elsif !IMPORTED_SUBTYPES.include?(subtype) then :other_subtype
    end
  end

  def create_message(channel, entry, root, parentless, copies)
    author, app_name = author_for(entry)
    html = message_html(entry, copies)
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
    edited_at = dig(entry, "edited", "ts").to_s[TS_FORMAT]&.then { |edited| slack_time(edited) }
    broadcast = root.present? && entry["subtype"].in?(%w[thread_broadcast reply_broadcast])
    message = channel.messages.new(user: author, app_name: app_name, thread_root_id: root&.id, also_in_channel: broadcast,
                                   content: html, import_ref: ts, created_at: time, updated_at: edited_at || time,
                                   edited_at: edited_at, imported: true)
    unless message.save
      @counts[:unstorable] += 1
      discard_copies(copies)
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
    import_pin(message, author, entry["pinned_to"]) if entry["pinned_to"].present?
    tally_copies(copies)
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
  def message_html(entry, copies = nil)
    text = entry["text"].to_s
    text = attachments_text(entry["attachments"]) if text.strip.empty?
    parts = [ Mrkdwn.to_html(text, @mrkdwn) ]
    entry_files(entry).each do |file|
      copy = copies&.[](file["id"].to_s)
      parts << file_html(file, copy)
      # Copies are counted once the message is saved (tally_copies)
      @counts[:files] += 1 unless copy
    end
    parts.compact.join.presence
  end

  def entry_files(entry)
    Array(entry["files"] || [ entry["file"] ].compact).select { |file| file.is_a?(Hash) }
  end

  # The files of an entry FileCopy can copy: uploaded to Slack, with an id,
  # neither deleted, hidden nor a link to elsewhere
  def uploaded_files(entry)
    entry_files(entry).select { |file| file["id"].present? && !external_url(file) && file_name(file) }
  end

  def files_to_copy?(entry)
    @file_copy.present? && skip_reason(entry).nil? && uploaded_files(entry).any?
  end

  # The entry's uploaded files, copied before the write that adds them to
  # their message (see import_messages): Slack file id => its blob, or the
  # FileCopy::REASONS key it was not copied for, or :attached when an earlier
  # run copied it into the message, or :dry_run (a dry run downloads nothing)
  def prepare_files(entry, by_ts)
    return unless files_to_copy?(entry)

    imported = by_ts[entry["ts"].to_s]
    attached = imported ? copied_slack_ids(imported.id) : Set.new
    uploaded_files(entry).to_h do |file|
      id = file["id"].to_s
      copy = if attached.include?(id) then :attached
      elsif @dry_run then :dry_run
      else
        begin
          @file_copy.copy(file, user: @users_by_slack_id[entry["user"].to_s] || placeholder)
        rescue FileCopy::Failed => e
          e.reason
        end
      end
      [ id, copy ]
    end
  end

  # The Slack ids of the files copied into a message
  def copied_slack_ids(message_id)
    rich_texts = ActionText::RichText.where(record_type: "Message", record_id: message_id, name: "content")
    ActiveStorage::Blob.joins(:attachments)
      .where(active_storage_attachments: { name: "embeds", record_type: "ActionText::RichText", record_id: rich_texts.select(:id) })
      .filter_map { |blob| blob.metadata[FileCopy::SLACK_ID_KEY] }.to_set
  end

  # Files this run copied for a message an earlier run imported (without
  # them, or when they failed then): each takes the place of its line, or
  # goes at the end when the line is gone
  def add_files(message_id, entry, copies)
    @files_already_copied += copies.count { |_, copy| copy == :attached }
    pending = copies.reject { |_, copy| copy == :attached }
    return if pending.empty?

    message = Message.find(message_id)
    before = message.content.body.to_html
    fragment = message.content.body.fragment.update do |source|
      uploaded_files(entry).each do |file|
        next unless (copy = pending.delete(file["id"].to_s))

        html = file_html(file, copy)
        pattern = /\A📎 #{Regexp.escape(file_name(file))} \(not imported: Slack file(, [^()]*)?\)\z/
        line = source.css("div").find { |div| div.text.match?(pattern) }
        line ? line.replace(html) : source.add_child(html)
        tally_copy(copy)
      end
      source
    end
    return if fragment.to_html == before

    # Adding the files is not an edit: updated_at stays
    updated_at = message.updated_at
    ActiveRecord::Base.no_touching { message.update!(content: fragment.to_html) }
    message.update_column(:updated_at, updated_at)
  end

  def tally_copies(copies)
    copies&.each_value { |copy| tally_copy(copy) }
  end

  def tally_copy(copy)
    case copy
    when ActiveStorage::Blob then @files_copied += 1
    when :attached then @files_already_copied += 1
    when :dry_run then @files_to_copy += 1
    else @files_not_copied[copy] += 1
    end
  end

  # Copies whose message was not saved
  def discard_copies(copies)
    copies&.each_value do |copy|
      copy.purge if copy.is_a?(ActiveStorage::Blob)
    rescue StandardError => e
      Rails.logger.error "[SlackImport] Could not remove copied file #{copy.id}: #{e.message}"
    end
  end

  def attachments_text(attachments)
    Array(attachments).filter_map do |attachment|
      next unless attachment.is_a?(Hash)

      [ attachment["pretext"], attachment["title"], attachment["text"] ].map(&:to_s).compact_blank.join("\n").presence ||
        attachment["fallback"].to_s.presence
    end.join("\n")
  end

  # A Slack file as a line of text, or, copied (+copy+ is its blob), as an
  # attachment the way the composer embeds one. The export holds only links
  # to the files (url_private needs a token of the workspace), so without
  # SLACK_IMPORT_FILES nothing is downloaded. A file that was not copied
  # keeps its line, with the reason.
  def file_html(file, copy = nil)
    if copy.is_a?(ActiveStorage::Blob)
      url = PresignedUrlService.generate_for_blob(blob: copy)&.dig(:url)
      return ActionText::Attachment.from_attachable(copy, url: url).to_html
    end

    name = file_name(file)
    url = external_url(file)
    if url
      %(<div>📎 <a href="#{ERB::Util.html_escape(url)}">#{ERB::Util.html_escape(name || url)}</a></div>)
    elsif name
      reason = ", #{FileCopy::REASONS[copy]}" if FileCopy::REASONS.key?(copy)
      "<div>📎 #{ERB::Util.html_escape(name)} (not imported: Slack file#{reason})</div>"
    else
      # mode "tombstone" (deleted) or "hidden_by_limit" (beyond a free plan's history)
      "<div>📎 A file (not imported: deleted or hidden in Slack)</div>"
    end
  end

  def file_name(file)
    (file["name"].presence || file["title"].presence)&.to_s&.squish
  end

  # A file linked from elsewhere (Google Drive and the like)
  def external_url(file)
    url = file["url_external"].to_s if file["mode"] == "external" || file["is_external"]
    url if url&.match?(%r{\Ahttps?://}i)
  end

  # A message pinned in its Slack conversation is pinned here too, quietly,
  # when it is imported: a second run pins nothing, nor pins again a message
  # unpinned in Parletto since. An export doesn't say who pinned it or when,
  # so it is pinned by its author when they are a member of the channel, else
  # by the placeholder, at the message's time.
  def import_pin(message, author, pinned_to)
    unless Array(pinned_to).include?(@conversation_id)
      @counts[:pins] += 1
      return
    end

    pinner = @member_ids.include?(author.id) ? author : placeholder
    Pin.create!(message: message, channel: message.channel, pinned_by: pinner, created_at: message.created_at,
                updated_at: message.created_at)
    @pins += 1
  end

  def import_reactions(message, slack_reactions)
    seen = Set.new
    rows = []
    Array(slack_reactions).each do |slack_reaction|
      next unless slack_reaction.is_a?(Hash)

      emoji = Emoji[slack_reaction["name"]] || custom_emoji(slack_reaction["name"])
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

  # A Slack workspace emoji the organization has re-uploaded under the same
  # name, as a reaction stores it (":partyparrot:"), or nil. The export has
  # no emoji images, so the import never creates custom emoji itself.
  def custom_emoji(slack_name)
    @custom_emoji_names ||= CustomEmoji.where(organization_id: @organization.id).pluck(:name).to_set
    name = slack_name.to_s.sub(/::skin-tone-\d\z/, "").downcase
    ":#{name}:" if @custom_emoji_names.include?(name)
  end
end
