require "test_helper"
require "zip"
require_relative "../test_helpers/synthetic_slack_export"

# SlackImport on broken and odd exports, generated here: each one either stops
# before writing anything with an error that says what is wrong, or imports
# what it can and counts the rest in the summary. Nothing is half imported.
class SlackImportMalformedTest < ActionDispatch::IntegrationTest
  COUNTED = [ User, Channel, Message, Reaction, Mention, ChannelMembership, OrganizationMembership,
              ThreadParticipation, ActionText::RichText ].freeze

  USERS = [
    { id: "U1", name: "ana", real_name: "Ana Import", profile: { email: "ana.import@example.com" } },
    { id: "U2", name: "bo", real_name: "Bo Import", profile: { email: "bo.import@example.com" } }
  ].freeze
  CHANNELS = [
    { id: "C1", name: "town", members: %w[U1 U2] },
    { id: "C2", name: "dev", members: %w[U1] }
  ].freeze

  setup do
    @organization = organizations(:two)
    @scratch = Pathname.new(Dir.mktmpdir("slack-malformed-test"))
  end

  teardown do
    FileUtils.rm_rf(@scratch)
  end

  def slack_message(ts, text, user: "U1", **extra)
    { type: "message", ts: ts, user: user, text: text, **extra }
  end

  # A good export in +@scratch+/+name+, with +files+ (path => content, a
  # string or something to write as JSON; nil removes the file) on top
  def write_export(name = "export", files = {})
    dir = @scratch.join(name)
    base = {
      "users.json" => USERS,
      "channels.json" => CHANNELS,
      "town/2024-01-01.json" => [ slack_message("1704100000.000100", "Hello town"), slack_message("1704100060.000200", "Hi Ana", user: "U2") ],
      "town/2024-01-02.json" => [ slack_message("1704186400.000100", "Day two") ],
      "dev/2024-01-01.json" => [ slack_message("1704100100.000100", "Hello dev") ]
    }
    base.merge(files).each do |path, content|
      next if content.nil?

      dir.join(path).dirname.mkpath
      dir.join(path).binwrite(content.is_a?(String) ? content : JSON.generate(content))
    end
    dir
  end

  # +dir+ zipped, under +prefix+, with +extra+ entries (name => content)
  def zip(dir, prefix: "", extra: {}, name: "export.zip")
    path = @scratch.join(name)
    Zip::OutputStream.open(path.to_s) do |zip|
      dir.glob("**/*").select(&:file?).sort.each do |file|
        zip.put_next_entry("#{prefix}#{file.relative_path_from(dir)}")
        zip.write(file.binread)
      end
      extra.each do |entry, content|
        zip.put_next_entry(entry)
        zip.write(content)
      end
    end
    path
  end

  def import(path, **options)
    SlackImport.new(organization: @organization, path: path, **options).run
  end

  def row_counts
    COUNTED.to_h { |model| [ model.name, model.count ] }
  end

  # Runs the block and returns the folders it unzipped into. Tests run in
  # parallel, so the other workers' folders are left out.
  def unzipped_dirs
    made = []
    mktmpdir = Dir.method(:mktmpdir)
    tracking = lambda do |*args, &block|
      mktmpdir.call(*args) do |dir|
        made << dir if args.first == "slack-import"
        block.call(dir)
      end
    end
    Dir.stub(:mktmpdir, tracking) { yield }
    made
  ensure
    assert made.none? { |dir| File.exist?(dir) }, "the unzipped files are removed"
  end

  # Raises SlackImport::Error with +message+ and changes nothing in the
  # database or on disk
  def assert_rejected(path, message, **options)
    before = row_counts
    error = nil
    unzipped_dirs { error = assert_raises(SlackImport::Error) { import(path, **options) } }
    assert_match message, error.message
    assert_equal before, row_counts
    error
  end

  def channel(name)
    @organization.channels.find_by!(name: name)
  end

  # Fatal: rejected before anything is written

  test "a file that is not a zip" do
    file = @scratch.join("export.zip")
    file.write("just some text")
    assert_rejected file, /export\.zip is not a zip file\. Pass the zip Slack downloaded, or the folder it unzips to\./
  end

  test "a path that does not exist" do
    assert_rejected @scratch.join("nope.zip"), /nope\.zip does not exist/
  end

  test "a truncated zip" do
    data = zip(write_export).binread
    truncated = @scratch.join("truncated.zip")
    truncated.binwrite(data.byteslice(0, data.bytesize / 2))
    assert_rejected truncated, /truncated\.zip is damaged or incomplete, perhaps a download that did not finish\. Download the export from Slack again\./
  end

  test "a zip with a corrupted entry" do
    data = zip(write_export).binread
    # Flip bytes in the first entry's compressed data, past its local header
    corrupted = data.dup
    (60..80).each { |i| corrupted.setbyte(i, corrupted.getbyte(i) ^ 0xFF) }
    path = @scratch.join("corrupted.zip")
    path.binwrite(corrupted)
    assert_rejected path, /corrupted\.zip is damaged or incomplete/
  end

  test "an empty zip" do
    path = @scratch.join("empty.zip")
    Zip::OutputStream.open(path.to_s) { |_zip| }
    assert_rejected path, /empty\.zip is empty\./
  end

  test "a Discord export" do
    dir = @scratch.join("discord")
    dir.join("messages/c123").mkpath
    dir.join("messages/index.json").write(JSON.generate("123" => "general"))
    dir.join("messages/c123/messages.json").write("[]")
    dir.join("account").mkpath
    dir.join("account/user.json").write("{}")
    assert_rejected zip(dir), /looks like a Discord export, not a Slack one\. Parletto imports Slack workspace exports only\./

    chat_exporter = @scratch.join("chat-exporter")
    chat_exporter.mkpath
    chat_exporter.join("general.json").write(JSON.generate(guild: { id: "1", name: "Server" }, channel: {}, messages: []))
    assert_rejected chat_exporter, /looks like a Discord export/
  end

  test "a Mattermost export" do
    dir = @scratch.join("mattermost")
    dir.mkpath
    dir.join("import.jsonl").write(%({"type":"version","version":1}\n))
    assert_rejected zip(dir), /looks like a Mattermost export, not a Slack one/
  end

  test "a zip with no users.json or channels.json" do
    dir = @scratch.join("other")
    dir.mkpath
    dir.join("readme.txt").write("hello")
    assert_rejected zip(dir), /is not a Slack export: it has no users\.json or channels\.json\./
  end

  test "users.json or channels.json missing" do
    assert_rejected write_export("no-users", "users.json" => nil), /has no users\.json, so it is not a complete Slack export\./
    assert_rejected write_export("no-channels", "channels.json" => nil), /has no channels\.json, so it is not a complete Slack export\./
  end

  test "users.json or channels.json with nothing to import" do
    assert_rejected write_export("empty-users", "users.json" => []), /users\.json in .* lists no users, so there is nothing to import\./
    assert_rejected write_export("empty-channels", "channels.json" => []), /channels\.json in .* lists no channels, so there is nothing to import\./
    assert_rejected write_export("nameless", "channels.json" => [ { id: "C1" }, "C2" ]), /lists no channels/
  end

  test "users.json or channels.json that is not JSON, is empty, or is not a list" do
    assert_rejected write_export("bad-json", "channels.json" => "[{"), /channels\.json in .* is not valid JSON \(.+\)\. Download the export from Slack again\./
    assert_rejected write_export("empty-file", "users.json" => ""), /users\.json in .* is not valid JSON \(the file is empty\)/
    assert_rejected write_export("object", "users.json" => { users: USERS }), /users\.json in .* is not a list, as it is in a Slack export\./
  end

  test "a zip entry that climbs out of the folder writes nothing outside it" do
    outside = Pathname.new(Dir.tmpdir).join("pcore504-escaped.txt")
    outside.delete if outside.exist?
    path = zip(write_export, extra: { "../pcore504-escaped.txt" => "gotcha", "town/../../pcore504-escaped.txt" => "gotcha" })

    assert_rejected path, %r{holds "\.\./pcore504-escaped\.txt", which would be written outside the folder it is unzipped to\. Nothing was imported\.}
    assert_not outside.exist?
    assert_not @scratch.join("pcore504-escaped.txt").exist?
  end

  test "a zip entry with an absolute path" do
    path = zip(write_export, extra: { "Xetc/pcore504-absolute.txt" => "gotcha" })
    # Same length, so the zip stays valid
    data = path.binread.gsub("Xetc/pcore504", "/etc/pcore504")
    path.binwrite(data)

    assert_rejected path, /which would be written outside the folder it is unzipped to/
    assert_not File.exist?("/etc/pcore504-absolute.txt")
  end

  test "a zip bigger than the limit once unzipped, however well it compresses" do
    # 3 MB of zeros, a few kilobytes zipped
    path = zip(write_export, extra: { "town/2024-02-01.json" => "[#{" " * 3.megabytes}]" })
    assert_operator path.size, :<, 100.kilobytes

    assert_rejected path, /export\.zip is more than 1 MB once unzipped, more than the import takes\. Unzip it yourself and pass the folder, or set SLACK_IMPORT_MAX_MB higher\./,
                    max_bytes: 1.megabyte
  end

  test "the limit counts the bytes unzipped, not the sizes the zip claims" do
    path = zip(write_export)
    archive = SlackImport::Archive.new(path, 1.megabyte)
    Zip::File.open(path.to_s) do |zip|
      # A zip whose directory understates every size
      zip.entries.each { |entry| entry.instance_variable_set(:@size, 1) }
      Zip::File.stub(:open, ->(*, &block) { block.call(zip) }) do
        Dir.mktmpdir do |dir|
          archive.stub(:check_entries, nil) do
            archive.instance_variable_set(:@max_bytes, 10)
            error = assert_raises(SlackImport::Error) { archive.send(:extract, Pathname.new(dir)) }
            assert_match(/more than 0 MB once unzipped/, error.message)
          end
        end
      end
    end
  end

  # Zips that are odd but fine

  test "a zip of the export folder, with Mac extras, imports like the folder" do
    dir = write_export
    path = zip(dir, prefix: "Acme Slack export Jan 1 2024 - Jan 2 2024/",
                    extra: { "__MACOSX/._users.json" => "junk", "Acme Slack export Jan 1 2024 - Jan 2 2024/.DS_Store" => "junk" })

    result = nil
    assert_difference -> { Channel.count } => 2, -> { Message.count } => 4 do
      assert_equal 1, unzipped_dirs { result = import(path) }.size
    end
    assert_empty result.channel_errors
    assert_equal 0, result.counts[:unlisted_folders]
    assert_equal [ "Day two", "Hello town", "Hi Ana" ], channel("town").messages.map(&:plain_text).sort
  end

  test "importing the same zip twice creates no new rows and says already imported" do
    path = zip(write_export)
    import(path)

    before = row_counts
    result = import(path)

    assert_equal before, row_counts
    assert_equal 0, result.channels_created
    assert_equal 2, result.channels_already_imported
    assert_equal 0, result.messages
    assert_equal 4, result.messages_reused
    assert_empty result.created_users
    assert_equal 2, result.users_reused
    assert_includes result.summary, "Channels: 0 created, 2 already imported, 0 matched to an existing channel by name"
    assert_includes result.summary, "Messages: 0 imported (0 of them thread replies), 4 already imported"
    assert_includes result.summary, "Nothing new: everything in this export was imported before."
  end

  test "a dry run of a zip saves nothing and leaves no files" do
    before = row_counts
    result = nil
    assert_equal 1, unzipped_dirs { result = import(zip(write_export), dry_run: true) }.size

    assert_equal before, row_counts
    assert_includes result.summary, "Messages: 4 imported"
  end

  # No partial state: the import commits in batches (PCORE-509), whole
  # messages at a time, and the next run adds the rest

  class FailingUsersImport < SlackImport
    def import_users(*)
      super
      raise IOError, "disk on fire"
    end
  end

  test "an unexpected error before anything is committed leaves nothing behind" do
    before = row_counts
    import = FailingUsersImport.new(organization: @organization, path: zip(write_export))
    error = nil
    unzipped_dirs { error = assert_raises(SlackImport::Error) { import.run } }

    assert_equal "The import stopped on an unexpected error, and nothing was saved: IOError: disk on fire", error.message
    assert_not import.saved_anything?
    assert_equal before, row_counts
    assert_nil User.find_by(email: "ana.import@example.com")
  end

  # Fails on the +fail_at+th message it creates in channel +in+
  class FailingImport < SlackImport
    def initialize(fail_at:, fail_in:, **options)
      super(**options)
      @fail_at = fail_at
      @fail_in = fail_in
      @created_in_channel = 0
    end

    def create_message(channel, entry, root, parentless, copies)
      if channel.name == @fail_in && (@created_in_channel += 1) == @fail_at
        Message.create!(channel: channel, user: User.last, content: "Half of a batch")
        raise IOError, "disk on fire"
      end

      super
    end
  end

  # What a channel ends up holding, by Slack ids and names, so that two
  # organizations' imports compare
  def imported_state(organization)
    organization.channels.where.not(import_ref: nil).order(:import_ref).to_h do |channel|
      messages = channel.messages.order(:import_ref).includes(:user, :thread_root, reactions: :user, mentions: :user).map do |message|
        [ message.import_ref, message.plain_text, message.thread_root&.import_ref, message.user.name, message.app_name,
          message.also_in_channel, message.replies_count, message.reactions.map { |r| [ r.emoji, r.user.name ] }.sort,
          message.mentions.map { |m| m.user.name }.sort,
          ThreadParticipation.where(root_message_id: message.id).includes(:user).map { |p| [ p.user.name, p.unread_count ] }.sort ]
      end
      members = channel.channel_memberships.includes(:user).map { |m| [ m.user.name, m.unread_count ] }.sort
      [ channel.import_ref, { name: channel.name, members: members, messages: messages, last_message_at: channel.last_message_at } ]
    end
  end

  test "an error halfway through a multi-transaction import keeps whole messages, and the next run finishes it as one run would" do
    dir = @scratch.join("synthetic").tap(&:mkpath)
    SyntheticSlackExport.write(dir.to_s, channels: 3, per_channel: 40, members: 4)
    import = FailingImport.new(organization: @organization, path: dir, batch_seconds: 0, batch_pause: 0, fail_at: 26, fail_in: "scale-2")

    error = assert_raises(SlackImport::Error) { import.run }

    assert_equal "The import stopped in #scale-2 on an unexpected error: IOError: disk on fire. What it imported before " \
                 "the error is saved, as the summary shows. Run it again to import the rest: nothing is imported twice.", error.message
    assert import.saved_anything?
    assert_equal 40, channel("scale-1").messages.count
    # Each message committed on its own: the 25 before the error stay, the
    # failed one's transaction is rolled back with all it wrote
    assert_equal 25, channel("scale-2").messages.count
    assert_nil Message.find_by(plain_text: "Half of a batch")
    assert_nil @organization.channels.find_by(name: "scale-3")
    assert_equal 65, import.messages
    assert_includes import.summary, "Messages: 65 imported"
    assert_equal 0, ChannelMembership.where(channel: channel("scale-1")).where.not(unread_count: 0).count

    result = import(dir, batch_seconds: 0, batch_pause: 0)
    assert_equal 55, result.messages
    assert_equal 65, result.messages_reused
    assert_empty result.channel_errors

    clean = SlackImport.new(organization: organizations(:one), path: dir).run
    assert_equal 120, clean.messages
    assert_equal imported_state(organizations(:one)), imported_state(@organization)
  end

  test "a dry run is one transaction rolled back, whatever the batch size" do
    before = row_counts
    result = import(write_export, dry_run: true, batch_seconds: 0)

    assert_equal before, row_counts
    assert_not result.saved_anything?
    assert_includes result.summary, "Messages: 4 imported"
  end

  # Per item: skipped, counted, never a crash

  test "a day file that is not valid JSON, is empty or is not a list is skipped and named; the rest imports" do
    dir = write_export("export", "town/2024-01-02.json" => "[{\"type\": \"message\",",
                                 "town/2024-01-03.json" => "",
                                 "dev/2024-01-02.json" => { "type" => "message" })

    result = nil
    assert_difference -> { Message.count } => 3 do
      result = import(dir)
    end

    assert_empty result.channel_errors
    assert_equal 3, result.counts[:bad_day_files]
    assert_equal [ "Hello town", "Hi Ana" ], channel("town").messages.map(&:plain_text).sort
    summary = result.summary
    assert_includes summary, "Skipped day files that are empty or not valid JSON (each is named below): 3"
    assert_match %r{^Day file town/2024-01-02\.json skipped: not valid JSON \(.+\)$}, summary
    assert_includes summary, "Day file town/2024-01-03.json skipped: the file is empty"
    assert_includes summary, "Day file dev/2024-01-02.json skipped: not a list of messages"
  end

  test "byte order marks, UTF-16 and text that is not UTF-8" do
    bom = "\xEF\xBB\xBF".b
    utf16 = "\xFF\xFE".b + JSON.generate([ slack_message("1704300000.000100", "Grüße in UTF-16") ]).encode("UTF-16LE").b
    latin1 = JSON.generate([ slack_message("1704400000.000100", "caf_") ]).b.sub("caf_", "caf\xE9".b)
    dir = write_export("export", "users.json" => bom + JSON.generate(USERS),
                                 "town/2024-01-03.json" => utf16,
                                 "town/2024-01-04.json" => latin1)

    result = import(dir)

    assert_empty result.file_errors
    texts = channel("town").messages.order(:created_at).map(&:plain_text)
    assert_includes texts, "Grüße in UTF-16"
    assert_includes texts, "caf\u{FFFD}"
    assert_equal 1, result.counts[:invalid_encoding]
    assert_includes result.summary, "Files with text that is not valid UTF-8 (unreadable characters replaced with \u{FFFD}): 1"
  end

  test "emoji, right-to-left text and very long messages" do
    rtl = "שלום עולם مرحبا بالعالم"
    dir = write_export("export", "dev/2024-01-02.json" => [
      slack_message("1704200000.000100", "Ship it :rocket: 🚀👩🏽‍💻"),
      slack_message("1704200060.000200", rtl),
      slack_message("1704200120.000300", "long " * 20_000)
    ])

    result = import(dir)

    texts = channel("dev").messages.map(&:plain_text)
    assert_includes texts, "Ship it :rocket: 🚀👩🏽‍💻"
    assert_includes texts, rtl
    assert_equal 1, result.counts[:unstorable]
    assert_includes result.summary, "Skipped messages Parletto can't store (too long or invalid): 1"
  end

  test "messages from people missing from users.json, bots, subtypes and deleted users" do
    users = USERS + [ { id: "U3", name: "gone", deleted: true, real_name: "Gone Person", profile: { email: "gone@example.com" } },
                      { id: "B1", name: "ci", is_bot: true, profile: { bot_id: "B1" } } ]
    dir = write_export("export", "users.json" => users, "dev/2024-01-02.json" => [
      slack_message("1704200000.000100", "Who am I", user: "U404"),
      slack_message("1704200060.000200", "Bye", user: "U3"),
      { type: "message", subtype: "bot_message", ts: "1704200120.000300", bot_id: "B1", text: "Build passed" },
      { type: "message", subtype: "channel_join", ts: "1704200180.000400", user: "U2", text: "<@U2> has joined" },
      { type: "message", subtype: "huddle_thread", ts: "1704200240.000500", user: "U2", text: "" }
    ])

    result = import(dir)

    dev = channel("dev")
    assert_equal "Slack import", dev.messages.find_by!(import_ref: "1704200000.000100").user.name
    gone = dev.messages.find_by!(import_ref: "1704200060.000200").user
    assert_equal "Gone Person", gone.name
    assert gone.deleted?
    assert_equal "ci", dev.messages.find_by!(import_ref: "1704200120.000300").app_name
    assert_equal 1, result.counts[:unknown_authors]
    assert_equal 1, result.counts[:joins]
    assert_equal({ "huddle_thread" => 1 }, result.other_subtypes)
  end

  test "thread replies whose parent is missing and reactions by unknown people" do
    dir = write_export("export", "dev/2024-01-02.json" => [
      slack_message("1704200060.000200", "Orphan reply", thread_ts: "1600000000.000100"),
      slack_message("1704200120.000300", "Liked", reactions: [ { name: "+1", users: %w[U1 U404], count: 2 } ])
    ])

    result = import(dir)

    orphan = channel("dev").messages.find_by!(import_ref: "1704200060.000200")
    assert orphan.root?
    assert orphan.plain_text.start_with?("Reply in a Slack thread whose first message is not in the export")
    assert_equal 1, channel("dev").messages.find_by!(import_ref: "1704200120.000300").reactions.count
    assert_equal 1, result.counts[:parentless_replies]
    assert_equal 1, result.counts[:unknown_reactors]
  end

  test "file entries with no url, an expired url or a huge size become a line" do
    dir = write_export("export", "dev/2024-01-02.json" => [
      slack_message("1704200000.000100", "", subtype: "file_share", files: [
        { id: "F1", name: "huge.iso", size: 10**15, mode: "hosted" },
        { id: "F2", name: "expired.pdf", url_private: "https://files.slack.com/expired", size: -1 },
        { id: "F3", mode: "tombstone" },
        { id: "F4", name: 42, mode: "external", url_external: "javascript:alert(1)" }
      ])
    ])

    result = import(dir)

    text = channel("dev").messages.find_by!(import_ref: "1704200000.000100").plain_text
    assert_includes text, "📎 huge.iso (not imported: Slack file)"
    assert_includes text, "📎 expired.pdf (not imported: Slack file)"
    assert_includes text, "📎 A file (not imported: deleted or hidden in Slack)"
    assert_includes text, "📎 42 (not imported: Slack file)"
    assert_not_includes channel("dev").messages.last.content.body.to_html, "javascript:"
    assert_equal 4, result.counts[:files]
    assert_equal 0, ActiveStorage::Blob.count
  end

  test "archived and deleted channels, a channel with no folder and a folder with no channel" do
    channels = CHANNELS + [ { id: "C3", name: "old", is_archived: true }, { id: "C4", name: "removed", is_deleted: true },
                            { id: "C5", name: "quiet" } ]
    dir = write_export("export", "channels.json" => channels,
                                 "old/2024-01-01.json" => [ slack_message("1704100200.000100", "Archived talk") ],
                                 "removed/2024-01-01.json" => [ slack_message("1704100300.000100", "Deleted talk") ],
                                 "stray/2024-01-01.json" => [ slack_message("1704100400.000100", "Not listed") ])

    result = import(dir)

    assert channel("old").archived_at.present?
    assert_equal 1, channel("old").messages.count
    assert_nil @organization.channels.find_by(name: "removed")
    assert_equal 0, channel("quiet").messages.count
    assert_nil @organization.channels.find_by(name: "stray")
    assert_equal 1, result.counts[:deleted_channels]
    assert_equal 1, result.counts[:missing_folders]
    # removed and stray
    assert_equal 2, result.counts[:unlisted_folders]
    summary = result.summary
    assert_includes summary, "Skipped channels deleted in Slack: 1"
    assert_includes summary, "Channels with no folder of messages in the export (no messages imported): 1"
    assert_includes summary, "Folders not listed in channels.json (not imported): 2"
  end

  test "groups.json and dms.json there with their folders: both imported, their folders not counted as unlisted" do
    dir = write_export("export", "groups.json" => [ { id: "G1", name: "secret", members: %w[U1] } ],
                                 "dms.json" => [ { id: "D1", members: %w[U1 U2] } ],
                                 "secret/2024-01-01.json" => [ slack_message("1704100500.000100", "Private") ],
                                 "D1/2024-01-01.json" => [ slack_message("1704100600.000100", "Direct") ])

    result = import(dir)

    assert_equal 0, result.counts[:unlisted_folders]
    assert @organization.channels.find_by!(name: "secret").private_channel?
    assert_equal 1, result.private_created
    assert_equal 1, result.dms_created
    assert_equal 6, result.messages
  end

  test "channels.json entries with no id, no name or a name that is a path are skipped and never read" do
    outside = @scratch.join("outside")
    outside.mkpath
    outside.join("2024-01-01.json").write(JSON.generate([ slack_message("1704100700.000100", "From outside") ]))
    channels = CHANNELS + [ { name: "no-id" }, { id: "C6" }, { id: "C7", name: "../outside" }, "C8", { id: "C9", name: "linked" } ]
    dir = write_export("export", "channels.json" => channels)
    File.symlink(outside, dir.join("linked"))

    result = import(dir)

    assert_equal 4, result.counts[:unreadable_entries]
    assert_includes result.summary, "Skipped entries in users.json, channels.json, groups.json, dms.json or mpims.json with no id or name: 4"
    assert_equal 0, channel("linked").messages.count, "a folder linked outside the export is not read"
    assert_nil Message.find_by(import_ref: "1704100700.000100")
  end

  test "fields of the wrong shape are read as missing" do
    users = [ { id: "U1", name: "ana", profile: "not a hash" }, { id: "U2", real_name: "Bo Import", profile: { email: [ "x" ] } }, "U3", { name: "no id" } ]
    channels = [ { id: "C1", name: "town", purpose: "not a hash", members: [ { id: "U1" }, nil ] } ]
    dir = write_export("export", "users.json" => users, "channels.json" => channels, "town/2024-01-01.json" => [
      slack_message("1704100000.000100", "Edited oddly", edited: "yes"),
      slack_message("1704100060.000200", "Bot profile list", subtype: "bot_message", bot_profile: [ "x" ], user: nil),
      slack_message("not-a-ts", "Bad ts"),
      slack_message(1704100120, "Number ts"),
      "just a string",
      [ "an array" ],
      { type: "message", ts: "1704100180.000300", user: { id: "U1" }, text: { "rich" => true }, reactions: { name: "+1" },
        files: { name: "x" }, thread_ts: [ 1 ] }
    ], "town/2024-01-02.json" => nil)

    result = nil
    assert_nothing_raised { result = import(dir) }

    town = channel("town")
    assert_nil town.description
    assert_equal 4, town.messages.count
    assert_not town.messages.find_by!(import_ref: "1704100000.000100").edited?
    assert_equal "Slack bot", town.messages.find_by!(import_ref: "1704100060.000200").app_name
    assert town.messages.exists?(import_ref: "1704100120")
    assert_equal 3, result.counts[:non_messages]
    assert_equal 2, result.counts[:unreadable_entries]
  end
end
