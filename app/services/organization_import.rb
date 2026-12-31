# Reads an OrganizationExport JSON file back into an
# existing organization, for example to move from app.parletto.com to your own
# server. Run by the operator with `parletto:import:parletto`.
#
# Members are matched by email; missing ones get an account with the exported
# name, title, pronouns, time zone and notification schedule and a random
# password; existing accounts keep theirs. Exported owners join as members
# unless keep_owners is set, and both
# lists are in the summary. Guests join as guests. Someone who is already
# a member keeps their role. Messages by people who are not in the export's
# member list (deleted accounts, people who left) post as one "Parletto import"
# placeholder per organization, which can't sign in.
#
# Channels are matched by name ignoring case, DMs by their exact set of members.
# A created public channel keeps its default-for-new-members flag; a reused one
# keeps its own.
# Messages keep their plain text, author, time, thread, reactions and pin.
# Attachments are only URLs in the export, so they are counted and skipped, and
# a message with nothing but attachments is skipped. A channel's documents
# keep their formatted text, history and comment threads, without their files
# (an export from before documents has one canvas per channel, which becomes
# a "Canvas" document).
#
# The message retention period is taken only when the organization
# has none, so it never shortens one an owner already picked. The welcome
# message likewise only fills in a blank one.
#
# Custom emoji come with their image. One whose name the organization already
# uses is left alone, and one whose image is missing or not a PNG, GIF or WebP
# of at most 256 KB is counted and skipped. Aliases come after the emoji, and
# one whose custom emoji isn't there is skipped too.
#
# Running it again with the same export creates nothing new: each imported
# message stores "parletto:<exported id>" in messages.import_ref, unique per
# channel. Each channel is imported in its own transaction, so a bad channel
# aborts only itself.
#
# Messages are created directly rather than through MessageCreationService, so
# nobody is notified and no link previews are fetched. Imported channels end up
# read for everyone.
class OrganizationImport
  include ImportSupport

  class Error < StandardError; end

  PLACEHOLDER_NAME = "Parletto import".freeze
  REF_PREFIX = "parletto:".freeze
  KINDS = %w[public_channel private_channel dm].freeze

  attr_reader :created_users, :users_reused, :owners_kept, :owners_demoted, :channels_created, :channels_reused,
              :messages, :replies, :reactions, :pins, :already_imported, :skipped, :channel_errors,
              :emojis_created, :emojis_existing, :bookmarks, :documents, :document_revisions, :document_comment_threads,
              :document_comments, :message_retention_days,
              :welcome_message_imported

  def initialize(organization:, path:, keep_owners: false)
    @organization = organization
    @path = Pathname.new(path.to_s)
    @keep_owners = keep_owners
    @created_users = []
    @users_reused = 0
    @owners_kept = []
    @owners_demoted = []
    @channels_created = 0
    @channels_reused = 0
    @messages = 0
    @replies = 0
    @reactions = 0
    @pins = 0
    @already_imported = 0
    @skipped = Hash.new(0)
    @channel_errors = {}
    @emojis_created = 0
    @emojis_existing = 0
    @bookmarks = 0
    @documents = 0
    @document_revisions = 0
    @document_comment_threads = 0
    @document_comments = 0
  end

  def run
    export = read_export
    check_version(export.dig("organization", "parletto_version"))
    import_message_retention(export["organization"]["message_retention_days"])
    import_welcome_message(export["organization"]["welcome_message"])
    # One members refetch for the import, not one per membership
    MembershipBroadcast.batch do
      import_members(list(export, "members"))
      import_custom_emojis(list(export, "custom_emojis"))
      messages_by_channel = list(export, "messages").group_by { |message| message["channel_id"] }
      list(export, "channels").each do |exported_channel|
        import_channel(exported_channel, messages_by_channel.fetch(exported_channel["id"], []))
      end
    end
    record_audit_event
    self
  end

  def summary
    lines = []
    lines << "Users: #{@created_users.size} created, #{@users_reused} reused"
    lines << "Channels: #{@channels_created} created, #{@channels_reused} reused"
    lines << "Messages: #{@messages} (#{@replies} of them thread replies), #{@already_imported} already imported"
    lines << "Reactions: #{@reactions}"
    lines << "Pins: #{@pins}"
    lines << "Bookmarks: #{@bookmarks}"
    lines << "Documents: #{@documents} (#{@document_revisions} saved versions)"
    lines << "Document comments: #{@document_comments} in #{@document_comment_threads} threads"
    lines << "Custom emoji: #{@emojis_created} created, #{@emojis_existing} already there"
    lines << "Message retention set to #{@message_retention_days} days from the export" if @message_retention_days
    lines << "Welcome message taken from the export" if @welcome_message_imported
    @skipped.sort.each { |reason, count| lines << "Skipped #{reason}: #{count}" }
    @channel_errors.each { |name, error| lines << "Channel #{name} not imported: #{error}" }
    if @owners_kept.any?
      lines << "Owners in the export, kept as owners (IMPORT_KEEP_OWNERS=1):"
      @owners_kept.each { |user| lines << "  #{user.name} <#{user.email}>" }
    end
    if @owners_demoted.any?
      lines << "Owners in the export, added as members (run again with IMPORT_KEEP_OWNERS=1 to keep them owners):"
      @owners_demoted.each { |user| lines << "  #{user.name} <#{user.email}>" }
    end
    if @created_users.any?
      lines << "Created users (send them an invitation or a link from bin/rails parletto:reset_password EMAIL=...):"
      @created_users.each { |user| lines << "  #{user.name} <#{user.email}>" }
    end
    lines.join("\n")
  end

  private

  def read_export
    raise Error, "#{@path} is not a file. Pass the parletto-<slug>-<date>.json file from Settings → Details." unless @path.file?

    export = JSON.parse(@path.read)
    raise Error, "#{@path} is not a Parletto organization export" unless export.is_a?(Hash) && export["organization"].is_a?(Hash)
    export
  rescue JSON::ParserError => e
    raise Error, "#{@path} is not valid JSON: #{e.message.lines.first&.strip}"
  end

  def list(export, key)
    entries = export.fetch(key, [])
    raise Error, "#{@path}: #{key} is not a list" unless entries.is_a?(Array) && entries.all?(Hash)
    entries
  end

  def check_version(version)
    unless version.is_a?(String) && Gem::Version.correct?(version)
      raise Error, "#{@path} has no valid parletto_version, so it is not a Parletto organization export"
    end
    return if Gem::Version.new(version) <= Gem::Version.new(Parletto::VERSION)

    raise Error, "#{@path} was exported by Parletto #{version}, which is newer than this server " \
      "(#{Parletto::VERSION}). Upgrade this server to #{version} or later and import again."
  end

  def import_message_retention(days)
    return unless Organization::MESSAGE_RETENTION_DAYS.include?(days)
    return if @organization.message_retention_days

    @organization.update!(message_retention_days: days)
    @message_retention_days = days
  end

  def import_welcome_message(message)
    return unless message.is_a?(String) && message.strip.present?
    return if @organization.welcome_message
    return if message.strip.length > Organization::WELCOME_MESSAGE_MAX_LENGTH

    @organization.update!(welcome_message: message)
    @welcome_message_imported = true
  end

  # Maps every exported user id to a Parletto user
  def import_members(members)
    @users_by_export_id = {}
    members.each do |member|
      email = member["email"].to_s.strip.downcase
      next if email.empty?

      user = User.find_by(email: email)
      if user
        @users_reused += 1
      else
        user = build_imported_user(name: member["name"].to_s.squish.presence || email.split("@").first, email: email,
                                   title: member["title"].to_s.squish, pronouns: member["pronouns"].to_s.squish)
        unless user.persisted?
          @skipped["members with an invalid email or name (their messages are posted by #{PLACEHOLDER_NAME})"] += 1
          next
        end
        import_notification_settings(user, member)
        @created_users << user
      end
      add_to_organization(user, member["role"])
      @users_by_export_id[member["id"]] = user
    end
  end

  # The time zone and notification schedule of an account the import
  # created; one it doesn't know or can't save leaves the defaults
  NOTIFICATION_SETTINGS = %w[time_zone notification_schedule_days notification_schedule_start_minute notification_schedule_end_minute notification_schedule_hours].freeze

  def import_notification_settings(user, member)
    settings = member.slice(*NOTIFICATION_SETTINGS).compact
    return if settings.empty?

    user.assign_attributes(settings)
    user.save || user.restore_attributes(NOTIFICATION_SETTINGS)
  end

  def add_to_organization(user, exported_role)
    owner = exported_role == "owner"
    # A guest stays a guest, so the import never opens every channel to them
    role = exported_role == "guest" ? "guest" : (owner && @keep_owners ? "owner" : "member")
    membership = @organization.organization_memberships.find_by(user: user)
    membership ||= begin
      check_membership_policy(user)
      @organization.organization_memberships.create!(user: user, role: role)
    end
    return unless owner

    (membership.owner? ? @owners_kept : @owners_demoted) << user
  end

  # A host's MembershipPolicy (a seat cap) stops the import at the first
  # person it refuses; the people added before stay
  def check_membership_policy(user)
    decision = MembershipPolicy.can_add_member?(@organization, user)
    return if decision.allowed?

    raise Error, "The import stopped adding #{user.email} to the organization: #{decision.reason} " \
                 "The people added before are kept; run it again once the organization can take more."
  end

  def user_for(export_id)
    @users_by_export_id[export_id] || placeholder
  end

  def placeholder
    @placeholder ||= find_or_create_placeholder(name: PLACEHOLDER_NAME, email: "parletto-import-#{@organization.id}@parletto.invalid")
  end

  # The operator runs the import without an account, so the
  # placeholder is the actor and the log reads "Parletto import imported data
  # into the organization". Only counts of what was created, never the path.
  def record_audit_event
    AuditEvent.record!(organization: @organization, actor: placeholder, action: "organization_imported",
      metadata: { format: "json", by: "operator", users_created: @created_users.size,
                  channels_created: @channels_created, messages_created: @messages, reactions_created: @reactions,
                  pins_created: @pins, bookmarks_created: @bookmarks, documents_created: @documents,
                  custom_emojis_created: @emojis_created })
  end

  def import_custom_emojis(exported_emojis)
    aliases, emojis = exported_emojis.partition { |entry| entry.is_a?(Hash) && entry["alias_for"].present? }
    (emojis + aliases).each do |entry|
      name = entry["name"].to_s.strip.delete_prefix(":").delete_suffix(":")
      if @organization.custom_emojis.exists?(name: name)
        @emojis_existing += 1
        next
      end

      if entry["alias_for"].present?
        import_emoji_alias(name, entry)
        next
      end

      file = emoji_image(entry["image"])
      unless file
        @skipped["custom emoji without a PNG, GIF or WebP image of at most 256 KB"] += 1
        next
      end

      emoji = @organization.custom_emojis.new(name: name, created_by: user_for(entry["created_by_id"]),
                                              created_at: time(entry["created_at"]) || Time.current)
      unless emoji.save
        @skipped["custom emoji with a name Parletto can't store"] += 1
        next
      end

      begin
        emoji.store_image!(file)
        @emojis_created += 1
      rescue ActiveStorageUploadService::UploadError
        emoji.destroy
        @skipped["custom emoji whose image could not be stored"] += 1
      end
    ensure
      file&.close(true)
    end
  end

  def import_emoji_alias(name, entry)
    emoji = @organization.custom_emojis.new(name: name, created_by: user_for(entry["created_by_id"]),
                                            created_at: time(entry["created_at"]) || Time.current)
    emoji.alias_for = entry["alias_for"]
    if emoji.save
      @emojis_created += 1
    else
      @skipped["custom emoji alias of an emoji that isn't there"] += 1
    end
  end

  # An uploaded file for the exported image, or nil when it is not one a
  # custom emoji can have
  def emoji_image(image)
    return unless image.is_a?(Hash)

    data = Base64.strict_decode64(image["data"].to_s)
    return if data.empty? || data.bytesize > CustomEmoji::MAX_IMAGE_SIZE

    tempfile = Tempfile.new("emoji", binmode: true)
    tempfile.write(data)
    tempfile.rewind
    file = ActionDispatch::Http::UploadedFile.new(tempfile: tempfile, type: image["content_type"].to_s,
                                                  filename: File.basename(image["filename"].to_s.presence || "emoji"))
    return file if CustomEmoji.allowed_image?(file)

    file.close(true)
    nil
  rescue ArgumentError
    nil
  end

  def import_channel(exported_channel, exported_messages)
    label = exported_channel["kind"] == "dm" ? "DM #{exported_channel["id"]}" : "##{exported_channel["name"]}"
    channel = nil
    ActiveRecord::Base.transaction do
      channel = find_or_create_channel(exported_channel)
      next unless channel

      join_members(channel, exported_channel, exported_messages)
      import_messages(channel, exported_messages)
      import_bookmarks(channel, exported_channel["bookmarks"])
      import_documents(channel, exported_channel)
    end
    mark_read(channel) if channel
  rescue Error, ActiveRecord::RecordInvalid, ActiveRecord::RecordNotUnique => e
    @channel_errors[label] = e.message
  end

  def find_or_create_channel(exported_channel)
    kind = exported_channel["kind"].to_s
    raise Error, "unknown kind #{kind.inspect}" unless KINDS.include?(kind)
    return find_or_create_dm(exported_channel) if kind == "dm"

    name = exported_channel["name"].to_s.squish
    existing = @organization.channels.not_deleted.where.not(kind: :dm).find_by("LOWER(name) = LOWER(?)", name)
    if existing
      @channels_reused += 1
      return existing
    end

    channel = @organization.channels.create!(
      name: name,
      kind: kind,
      description: exported_channel["description"].to_s.truncate(250).presence,
      archived_at: time(exported_channel["archived_at"]),
      only_owners_can_post: exported_channel["only_owners_can_post"] == true,
      # On unless the export turned it off (older exports lack it)
      join_leave_messages_enabled: exported_channel["join_leave_messages_enabled"] != false,
      default_for_new_members: kind == "public_channel" && exported_channel["default_for_new_members"] == true,
      created_at: time(exported_channel["created_at"]) || Time.current
    )
    @channels_created += 1
    channel
  end

  # A DM is the conversation between exactly these people, so it can only be
  # recreated when all of them are in the export's member list
  def find_or_create_dm(exported_channel)
    export_ids = Array(exported_channel["member_ids"])
    users = export_ids.filter_map { |id| @users_by_export_id[id] }
    if users.empty? || users.size < export_ids.size
      @skipped["DMs with someone who is not in the export's member list"] += 1
      return
    end

    # A DM with yourself (notes to self): one per person in the organization
    self_dm_user_id = users.first.id if exported_channel["self_dm"] == true && users.size == 1
    existing = if self_dm_user_id
      @organization.channels.find_by(self_dm_user_id: self_dm_user_id)
    else
      # Not someone's DM with themselves, even though it has one member
      @organization.channels.direct_messages.not_deleted.where(self_dm_user_id: nil)
        .with_exact_members(users.map(&:id)).first
    end
    if existing
      users.each { |user| user.ensure_membership_in(existing) } if self_dm_user_id
      @channels_reused += 1
      return existing
    end

    channel = @organization.channels.create!(kind: :dm, self_dm_user_id: self_dm_user_id,
      created_at: time(exported_channel["created_at"]) || Time.current)
    users.each { |user| user.ensure_membership_in(channel) }
    @channels_created += 1
    channel
  end

  # Private channels list their members. Public channels don't, so the people
  # who posted in them join, which puts the channel in their sidebar.
  def join_members(channel, exported_channel, exported_messages)
    return if channel.dm?

    export_ids = channel.public_channel? ? exported_messages.map { |m| m["user_id"] } : Array(exported_channel["member_ids"])
    export_ids.uniq.each { |id| @users_by_export_id[id]&.ensure_membership_in(channel) }
  end

  def import_messages(channel, exported_messages)
    by_id = {}
    exported_messages.sort_by { |entry| entry["id"].to_i }.each do |entry|
      ref = "#{REF_PREFIX}#{entry["id"]}"
      existing = channel.messages.find_by(import_ref: ref)
      if existing
        @already_imported += 1
        by_id[entry["id"]] = existing
        next
      end

      root = nil
      if entry["thread_parent_id"].present?
        root = by_id[entry["thread_parent_id"]] || channel.messages.find_by(import_ref: "#{REF_PREFIX}#{entry["thread_parent_id"]}")
        unless root&.root?
          @skipped["thread replies without their parent message"] += 1
          next
        end
      end

      message = create_message(channel, entry, ref, root)
      by_id[entry["id"]] = message if message
    end
  end

  def create_message(channel, entry, ref, root)
    @skipped["attachments (uploads are not in the export)"] += Array(entry["attachments"]).size
    html = html_for(entry["plain_text"].to_s)
    unless html
      @skipped["messages with no text (attachments only)"] += 1
      return
    end

    author = user_for(entry["user_id"])
    created_at = time(entry["created_at"]) || Time.current
    # A join line stays one; exports from before kind was recorded have none
    kind = Message::KINDS.include?(entry["kind"]) && root.nil? ? entry["kind"] : Message::MESSAGE_KIND
    message = channel.messages.new(user: author, thread_root: root, content: html, import_ref: ref, kind: kind,
                                   created_at: created_at, updated_at: created_at, edited_at: time(entry["edited_at"]))
    unless message.save
      @skipped["messages Parletto can't store (#{message.errors.full_messages.to_sentence})"] += 1
      return
    end

    ThreadParticipation.find_or_create_by!(user: author, root_message: root || message)
    ThreadParticipation.find_or_create_by!(user: root.user, root_message: root) if root
    @replies += 1 if root
    @messages += 1
    import_reactions(message, entry["reactions"])
    import_pin(message, entry["pin"])
    message
  end

  # Plain text back into the composer's HTML: one div, a <br> per line break
  def html_for(text)
    return nil if text.strip.empty?

    "<div>#{text.strip.split("\n", -1).map { |line| ERB::Util.html_escape(line) }.join("<br>")}</div>"
  end

  def import_reactions(message, exported_reactions)
    return unless exported_reactions.is_a?(Hash)

    exported_reactions.each do |emoji, export_ids|
      Array(export_ids).each do |export_id|
        user = @users_by_export_id[export_id]
        unless user
          @skipped["reactions by someone who is not in the export's member list"] += 1
          next
        end

        reaction = message.reactions.find_or_initialize_by(user: user, emoji: emoji)
        next if reaction.persisted?

        reaction.created_at = message.created_at
        if reaction.save
          @reactions += 1
        else
          @skipped["reactions Parletto can't store"] += 1
        end
      end
    end
  end

  def import_pin(message, exported_pin)
    return unless exported_pin.is_a?(Hash)

    pinned_at = time(exported_pin["pinned_at"]) || message.created_at
    message.create_pin!(channel: message.channel, pinned_by: user_for(exported_pin["pinned_by_id"]),
                        created_at: pinned_at, updated_at: pinned_at)
    @pins += 1
  end

  # A bookmark whose URL the channel already has is skipped, so a
  # second import adds nothing; so is one past the cap or with a URL that is
  # not http or https.
  def import_bookmarks(channel, exported_bookmarks)
    return unless exported_bookmarks.is_a?(Array)

    exported_bookmarks.select { |entry| entry.is_a?(Hash) }.sort_by { |entry| entry["position"].to_i }.each do |entry|
      next if channel.channel_bookmarks.exists?(url: entry["url"].to_s.strip)

      bookmark = channel.channel_bookmarks.new(title: entry["title"].to_s.truncate(ChannelBookmark::TITLE_MAX_LENGTH),
                                               url: entry["url"].to_s, created_by: user_for(entry["created_by_id"]),
                                               created_at: time(entry["created_at"]) || Time.current)
      if bookmark.save
        @bookmarks += 1
      else
        @skipped["bookmarks Parletto can't store (#{bookmark.errors.full_messages.to_sentence})"] += 1
      end
    end
  end

  # A channel that has no documents yet gets the exported ones with their
  # history, oldest first; an export from before documents has the channel's
  # canvas instead, which becomes a document titled "Canvas". The versions
  # start again at 1, in the exported order, and each document is at the
  # last one. People who are not in the export's member list are left out,
  # like a deleted account. A channel that already has documents keeps them,
  # so a second import adds nothing. Files are only URLs in the export, so
  # they are counted and skipped, like a message's: the current version's
  # once, not again for each saved version that has them.
  def import_documents(channel, exported_channel)
    exported = exported_channel["documents"]
    exported = [ exported_channel["canvas"].merge("title" => ChannelDocument::CANVAS_TITLE) ] if
      exported.nil? && exported_channel["canvas"].is_a?(Hash)
    exported = Array(exported).select { |entry| entry.is_a?(Hash) }
    return if exported.empty? || channel.dm?
    if channel.documents.exists?
      @skipped["documents of channels that already have some"] += exported.size
      return
    end

    exported.each { |entry| import_document(channel, entry) }
  end

  def import_document(channel, exported_document)
    exported_revisions = Array(exported_document["revisions"]).select { |entry| entry.is_a?(Hash) }
      .sort_by { |entry| entry["version"].to_i }
    updated_at = time(exported_document["updated_at"]) || Time.current
    document = channel.documents.build(organization: @organization, body: document_html(exported_document),
                                       title: exported_document["title"].to_s.squish.truncate(ChannelDocument::MAX_TITLE_LENGTH).presence ||
                                         ChannelDocument::CANVAS_TITLE,
                                       created_by: @users_by_export_id[exported_document["created_by_id"]],
                                       last_edited_by: @users_by_export_id[exported_document["last_edited_by_id"]],
                                       lock_version: [ exported_revisions.size, 1 ].max,
                                       created_at: time(exported_document["created_at"]) ||
                                         time(exported_revisions.first&.dig("created_at")) || updated_at,
                                       updated_at: updated_at)
    # Saving the body would touch the document at commit, over the exported time
    ChannelDocument.no_touching do
      unless document.save
        @skipped["documents Parletto can't store (#{document.errors.full_messages.to_sentence})"] += 1
        return
      end

      exported_revisions.each.with_index(1) do |entry, version|
        document.revisions.create!(version: version, editor: @users_by_export_id[entry["editor_id"]],
                                   body: document_html(entry, count_files: false), created_at: time(entry["created_at"]) || updated_at)
        @document_revisions += 1
      end
    end
    @documents += 1
    import_comment_threads(document, Array(exported_document["comments"]).select { |entry| entry.is_a?(Hash) })
  end

  # A document's comment threads, resolved ones too, by the new accounts.
  # Each is anchored again in the imported text by its quote, the occurrence
  # nearest its exported offset, and marked there as a new comment would be;
  # one whose quote isn't in the text keeps its offsets and shows as
  # "original text changed". A thread none of whose comments can be stored
  # is skipped, since a thread goes with its last comment.
  def import_comment_threads(document, exported_threads)
    threads = exported_threads.filter_map { |entry| import_comment_thread(document, entry) }
    return if threads.empty?

    text = document.document_text
    anchors = threads.filter_map do |thread|
      range = thread.locate(text)
      next unless range

      thread.update_columns(start_offset: range[0], end_offset: range[1]) unless [ thread.start_offset, thread.end_offset ] == range
      [ thread.id, thread.quoted_text, range[0] ]
    end
    document.wrap_comment_marks!(anchors) if anchors.any?
  end

  def import_comment_thread(document, entry)
    created_at = time(entry["created_at"]) || document.updated_at
    resolved_at = time(entry["resolved_at"])
    thread = document.comment_threads.build(quoted_text: entry["quoted_text"].to_s,
      start_offset: integer(entry["start_offset"]), end_offset: integer(entry["end_offset"]),
      author: @users_by_export_id[entry["author_id"]], resolved_at: resolved_at,
      resolved_by: resolved_at && @users_by_export_id[entry["resolved_by_id"]],
      created_at: created_at, updated_at: time(entry["updated_at"]) || created_at)
    Array(entry["comments"]).select { |comment| comment.is_a?(Hash) }.each do |exported_comment|
      comment = thread.comments.build(author: @users_by_export_id[exported_comment["author_id"]],
        body: exported_comment["body"].to_s, created_at: time(exported_comment["created_at"]) || created_at)
      next if comment.valid?

      thread.comments.delete(comment)
      @skipped["document comments Parletto can't store (#{comment.errors.full_messages.to_sentence})"] += 1
    end
    if thread.comments.empty?
      @skipped["document comment threads without a comment Parletto can store"] += 1
      return
    end
    unless thread.save
      @skipped["document comment threads Parletto can't store (#{thread.errors.full_messages.to_sentence})"] += 1
      return
    end

    @document_comment_threads += 1
    @document_comments += thread.comments.size
    thread
  end

  # The exported HTML without any attachment element, since those point at
  # records on the server it came from, nor comment marks, which hold its
  # thread ids (exports from v0.1.36 have them)
  def document_html(entry, count_files: true)
    @skipped["attachments (uploads are not in the export)"] += Array(entry["attachments"]).size if count_files
    html = ActionText::Fragment.from_html(entry["body_html"].to_s)
      .replace(ActionText::Attachment.tag_name) { "" }.to_html
    html.include?("<mark") ? DocumentText.without_marks(html) : html
  end

  def integer(value)
    Integer(value.to_s, 10, exception: false)
  end

  def time(value)
    value.present? ? Time.zone.parse(value.to_s) : nil
  end
end
