# PCORE-208: imports an unzipped Slack workspace export (users.json,
# channels.json and one folder of YYYY-MM-DD.json files per channel) into an
# existing organization. Run by the operator with `parletto:import:slack`.
#
# Slack users with an email become (or are matched to) Parletto users and
# organization members. Everyone else, bots and deleted users without email,
# posts as one "Slack import" placeholder per organization, which can't sign
# in. Only public channels are imported. Files, pins, bookmarks, joins and
# leaves are counted and skipped.
#
# Running it again with the same export creates nothing new: each imported
# message stores its Slack `ts` in messages.import_ref, unique per channel.
# Each channel is imported in its own transaction, so a bad file aborts that
# channel and the import moves on to the next one.
#
# Messages are created directly rather than through MessageCreationService, so
# nobody is notified and no link previews are fetched. Mentions still go
# through MentionParserService. Imported channels end up read for everyone.
class SlackImport
  class Error < StandardError; end

  PLACEHOLDER_NAME = "Slack import".freeze
  IMPORTED_SUBTYPES = [ nil, "thread_broadcast", "bot_message" ].freeze
  SKIPPED_SUBTYPES = {
    "channel_join" => "joins and leaves",
    "channel_leave" => "joins and leaves",
    "file_share" => "files",
    "pinned_item" => "pins",
    "channel_pin" => "pins",
    "bookmark_added" => "bookmarks",
    "bookmark_removed" => "bookmarks"
  }.freeze

  attr_reader :created_users, :users_reused, :channels_created, :channels_reused,
              :messages, :replies, :reactions, :already_imported, :skipped, :channel_errors

  def initialize(organization:, path:)
    @organization = organization
    @path = Pathname.new(path.to_s)
    @created_users = []
    @users_reused = 0
    @channels_created = 0
    @channels_reused = 0
    @messages = 0
    @replies = 0
    @reactions = 0
    @already_imported = 0
    @skipped = Hash.new(0)
    @channel_errors = {}
  end

  def run
    raise Error, "#{@path} is not a directory. Unzip the Slack export and pass the folder." unless @path.directory?

    slack_users = read_json("users.json")
    slack_channels = read_json("channels.json")
    import_users(slack_users)
    slack_channels.each { |slack_channel| import_channel(slack_channel) }
    self
  end

  def summary
    lines = []
    lines << "Users: #{@created_users.size} created, #{@users_reused} reused"
    lines << "Channels: #{@channels_created} created, #{@channels_reused} reused"
    lines << "Messages: #{@messages} (#{@replies} of them thread replies), #{@already_imported} already imported"
    lines << "Reactions: #{@reactions}"
    @skipped.sort.each { |reason, count| lines << "Skipped #{reason}: #{count}" }
    @channel_errors.each { |name, error| lines << "Channel ##{name} not imported: #{error}" }
    if @created_users.any?
      lines << "Created users (send them an invitation or a link from bin/rails parletto:reset_password EMAIL=...):"
      @created_users.each { |user| lines << "  #{user.name} <#{user.email}>" }
    end
    lines.join("\n")
  end

  private

  def read_json(relative)
    file = @path.join(relative)
    raise Error, "#{file} is missing. Is #{@path} an unzipped Slack export?" unless file.file?

    entries = JSON.parse(file.read)
    raise Error, "#{file} is not a list" unless entries.is_a?(Array) && entries.all?(Hash)
    entries
  rescue JSON::ParserError => e
    raise Error, "#{file} is not valid JSON: #{e.message.lines.first&.strip}"
  end

  # Maps every Slack user id to a Parletto user
  def import_users(slack_users)
    @users_by_slack_id = {}
    slack_users.each do |slack_user|
      email = slack_user.dig("profile", "email").to_s.strip.downcase
      next if email.empty? || slack_user["is_bot"]

      user = User.find_by(email: email)
      if user
        @users_reused += 1
      else
        user = create_user(slack_user, email)
        next unless user
      end
      @organization.organization_memberships.find_or_create_by!(user: user) { |m| m.role = "member" }
      @users_by_slack_id[slack_user["id"]] = user
    end
  end

  def create_user(slack_user, email)
    name = [ slack_user["real_name"], slack_user.dig("profile", "real_name"), slack_user["name"] ]
      .map { |candidate| candidate.to_s.squish }.find { |candidate| candidate.length >= 2 } || email.split("@").first
    password = SecureRandom.base58(32)
    user = User.new(name: name.truncate(50, omission: ""), email: email, password: password, password_confirmation: password)
    if user.save
      @created_users << user
      user
    else
      @skipped["users with an invalid email or name (their messages are posted by #{PLACEHOLDER_NAME})"] += 1
      nil
    end
  end

  def user_for(slack_id)
    @users_by_slack_id[slack_id] || placeholder
  end

  # Not an organization member, so it can't be mentioned. Marked deleted so it
  # can't sign in or ask for a password reset; its name still shows.
  def placeholder
    @placeholder ||= User.find_by(email: placeholder_email) || begin
      password = SecureRandom.base58(48)
      User.create!(name: PLACEHOLDER_NAME, email: placeholder_email, password: password,
                   password_confirmation: password, deleted_at: Time.current)
    end
  end

  def placeholder_email
    "slack-import-#{@organization.id}@parletto.invalid"
  end

  def import_channel(slack_channel)
    name = slack_channel["name"].to_s
    channel = nil
    ActiveRecord::Base.transaction do
      channel = find_or_create_channel(slack_channel)
      Array(slack_channel["members"]).each do |slack_id|
        user = @users_by_slack_id[slack_id]
        user&.ensure_membership_in(channel)
      end
      import_messages(channel, read_channel_messages(name))
    end
    mark_read(channel)
  rescue Error, ActiveRecord::RecordInvalid, ActiveRecord::RecordNotUnique => e
    @channel_errors[name] = e.message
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
    by_ts = {}
    entries.each do |entry|
      next unless importable?(entry)

      ts = entry["ts"].to_s
      @skipped["pins"] += 1 if entry["pinned_to"].present?
      existing = channel.messages.find_by(import_ref: ts)
      if existing
        @already_imported += 1
        by_ts[ts] = existing
        next
      end

      root = nil
      thread_ts = entry["thread_ts"].to_s
      if thread_ts.present? && thread_ts != ts
        root = by_ts[thread_ts] || channel.messages.find_by(import_ref: thread_ts)
        unless root&.root?
          @skipped["thread replies without their parent message"] += 1
          next
        end
      end

      message = create_message(channel, entry, root)
      by_ts[ts] = message if message
    end
  end

  def importable?(entry)
    subtype = entry["subtype"]
    reason =
      if entry["type"] != "message" then "non-message entries"
      elsif SKIPPED_SUBTYPES.key?(subtype) then SKIPPED_SUBTYPES[subtype]
      elsif !IMPORTED_SUBTYPES.include?(subtype) then "other message types (#{subtype})"
      end
    @skipped[reason] += 1 if reason
    reason.nil?
  end

  def create_message(channel, entry, root)
    @skipped["files"] += Array(entry["files"]).size
    author = entry["user"].present? && entry["subtype"] != "bot_message" ? user_for(entry["user"]) : placeholder
    html = Mrkdwn.to_html(entry["text"].to_s, users_by_slack_id: @users_by_slack_id)
    if html.nil?
      @skipped["messages with no text (files only)"] += 1
      return
    end

    time = Time.zone.at(entry["ts"].to_s.to_r)
    message = channel.messages.new(user: author, thread_root: root, content: html, import_ref: entry["ts"].to_s,
                                   created_at: time, updated_at: time)
    unless message.save
      @skipped["messages Parletto can't store (#{message.errors.full_messages.to_sentence})"] += 1
      return
    end

    MentionParserService.parse_and_create(message: message, organization: @organization, sender_user: author)
    ThreadParticipation.find_or_create_by!(user: author, root_message: root || message)
    ThreadParticipation.find_or_create_by!(user: root.user, root_message: root) if root
    @replies += 1 if root
    @messages += 1
    import_reactions(message, entry["reactions"])
    message
  end

  def import_reactions(message, slack_reactions)
    Array(slack_reactions).each do |slack_reaction|
      emoji = Emoji[slack_reaction["name"]]
      users = Array(slack_reaction["users"])
      unless emoji
        @skipped["reactions with an emoji Parletto has no mapping for"] += users.size
        next
      end

      users.each do |slack_id|
        reaction = message.reactions.find_or_create_by!(user: user_for(slack_id), emoji: emoji) do |r|
          r.created_at = message.created_at
        end
        @reactions += 1 if reaction.previously_new_record?
      end
    end
  end

  # Creating messages bumped unread counts as they committed. Nobody should
  # open Parletto to thousands of unread imported messages.
  def mark_read(channel)
    now = Time.current
    channel.channel_memberships.update_all(last_read_at: now, unread_count: 0, updated_at: now)
    ThreadParticipation.where(root_message_id: channel.messages.where.not(import_ref: nil).select(:id))
      .update_all(unread_count: 0)
    channel.update_column(:last_message_at, channel.messages.maximum(:created_at))
  end
end
