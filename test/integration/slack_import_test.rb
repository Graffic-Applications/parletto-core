require "test_helper"

# SlackImport on the hand-written export in test/fixtures/files/slack_export,
# shaped like Slack's documented export format. Users: Olive (has a Parletto
# account) and Ben with emails, Dana (deleted, with an email), Gus (no email),
# a deleted user who never posted, and a bot. Channels: #release-planning
# (archived; a thread with an edited reply and a broadcast reply, reactions,
# a bot message, files, a tombstone with a reply, a reply whose parent is
# outside the export, rich text, joins, topic, pins, a reminder, someone from
# another workspace, someone unknown, an unknown subtype, a deleted message)
# and #engineering. groups.json holds one private channel, #secret-plans,
# with Olive and no folder.
class SlackImportTest < ActionDispatch::IntegrationTest
  EXPORT = Rails.root.join("test/fixtures/files/slack_export")

  setup do
    @organization = organizations(:two)
    @olive = users(:one) # test1@example.com, not yet in organization two
  end

  def import(path = EXPORT, **options)
    SlackImport.new(organization: @organization, path: path, **options).run
  end

  def channel(name = "release-planning")
    @organization.channels.find_by!(name: name)
  end

  def message_with_ts(ts, name = "release-planning")
    channel(name).messages.find_by!(import_ref: ts)
  end

  def archived(slack_id)
    User.find_by!(email: "slack-#{@organization.id}-#{slack_id.downcase}@parletto.invalid")
  end

  # Builds an export in a scratch directory from the fixture and +changes+, a
  # block that gets the directory
  def with_export
    Dir.mktmpdir do |dir|
      FileUtils.cp_r("#{EXPORT}/.", dir)
      yield dir
    end
  end

  test "imports users, channels, messages, thread replies and reactions, with exact counts" do
    result = nil
    # Ben, archived Dana, Gus and Connie, and the Slack import placeholder;
    # the two channels and #secret-plans
    assert_difference -> { User.count } => 5, -> { Channel.count } => 3, -> { Message.count } => 15,
                      -> { Reaction.count } => 3, -> { Mention.count } => 2 do
      result = import
    end

    assert_equal [ "ben.slack@example.com" ], result.created_users.map(&:email)
    assert_equal 1, result.users_reused
    assert_equal 3, result.archived_created
    assert_equal 0, result.archived_reused
    assert_equal 2, result.channels_created
    assert_equal 1, result.private_created
    assert_equal 15, result.messages
    assert_equal 3, result.replies
    assert_equal 3, result.reactions
    assert_equal 1, result.pins
    assert_equal({ parentless_replies: 2, files: 3, unknown_authors: 1, deleted_messages: 2, joins: 1,
                   channel_changes: 1, pins: 1, reminders: 1, unknown_emoji: 1, unknown_reactors: 2,
                   missing_folders: 1 }, result.counts.to_h)
    assert_equal({ "huddle_thread" => 1 }, result.other_subtypes.to_h)
    assert_equal 3, result.files_skipped
    assert_equal 2, result.parentless_replies
    assert_empty result.channel_errors
  end

  test "the summary prints each count in the documented wording" do
    summary = import.summary

    assert_equal <<~SUMMARY.chomp, summary
      Users: 1 created, 1 reused
      Archived accounts (deleted in Slack or without an email, can't sign in): 3 created, 0 reused
      Channels: 2 created, 0 already imported, 0 matched to an existing channel by name
      Private channels: 1 created, 0 already imported, 0 matched to an existing private channel by name
      Messages: 15 imported (3 of them thread replies), 0 already imported
      Reactions: 3
      Pins: 1
      Thread replies whose parent is not in the export (imported as channel messages with a note): 2
      Files not imported (a line with the file name or link instead): 3
      Messages by people not in users.json (posted by Slack import): 1
      Skipped deleted messages: 2
      Skipped joins and leaves: 1
      Skipped topic, purpose, name and archive changes: 1
      Skipped pins: 1
      Skipped reminders: 1
      Skipped reactions with an emoji Parletto has no mapping for: 1
      Skipped reactions by bots or people not in users.json: 2
      Channels with no folder of messages in the export (no messages imported): 1
      Skipped other message types (huddle_thread): 1
      Created users (send them an invitation or a link from bin/rails parletto:reset_password EMAIL=...):
        Ben Slack <ben.slack@example.com>
    SUMMARY
  end

  test "docs/slack-import.md quotes every summary line" do
    docs = Rails.root.join("docs/slack-import.md").read

    SlackImport::COUNTERS.each_value { |label| assert_includes docs, label }
    SlackImport::FileCopy::REASONS.each_value { |reason| assert_includes docs, "(not imported: Slack file, #{reason})" }
    [ "Users: ", "Archived accounts (deleted in Slack or without an email, can't sign in): ", "Channels: ",
      "Private channels: ", "DMs and group DMs: ", "Messages: ", "Reactions: ", "Pins: ", "Files copied: ", "Files to copy (a dry run downloads nothing): ",
      "Files not copied (a line with the file name and the reason instead): ", "File groups.json skipped: ", "Skipped other message types (" ].each { |label| assert_includes docs, label }
    (SlackImport::SKIPPED_SUBTYPES.keys + SlackImport::IMPORTED_SUBTYPES.compact).each do |subtype|
      assert_includes docs, "`#{subtype}`"
    end
  end

  test "a second run of the same export creates nothing and says already imported" do
    import

    result = nil
    counts = [ User, Channel, Message, Reaction, Mention, ChannelMembership, OrganizationMembership, ThreadParticipation, Pin ]
    assert_no_difference counts.map { |model| -> { model.count } } do
      result = import
    end

    assert_empty result.created_users
    assert_equal 2, result.users_reused
    assert_equal 0, result.archived_created
    assert_equal 2, result.archived_reused # Dana and Gus; Connie is not in users.json
    assert_equal 2, result.channels_already_imported
    assert_equal 0, result.channels_reused
    assert_equal 0, result.messages
    assert_equal 15, result.messages_reused
    assert_equal 0, result.pins
    assert_includes result.summary, "Pins: 0"
    assert_includes result.summary, "Users: 0 created, 2 reused"
    assert_includes result.summary, "Channels: 0 created, 2 already imported, 0 matched to an existing channel by name"
    assert_includes result.summary, "Messages: 0 imported (0 of them thread replies), 15 already imported"
    assert_includes result.summary, "Nothing new: everything in this export was imported before."
  end

  test "a channel renamed in Parletto after the import is found again by its Slack id" do
    import
    channel.update!(name: "releases")

    result = nil
    assert_no_difference [ Channel, Message ].map { |model| -> { model.count } } do
      result = import
    end
    assert_equal 2, result.channels_already_imported
    assert_equal 15, result.messages_reused
    assert_equal "C001", @organization.channels.find_by!(name: "releases").import_ref
  end

  test "a later export with more history adds only the new messages, threaded onto imported parents" do
    import

    with_export do |dir|
      File.write("#{dir}/release-planning/2024-03-04.json", JSON.generate([
        { type: "message", ts: "1709550000.000100", user: "U002", text: "A new day" },
        { type: "message", ts: "1709550060.000200", user: "U002", text: "Late reply",
          thread_ts: "1709290000.000100", parent_user_id: "U001" }
      ]))

      result = nil
      assert_difference -> { Message.count } => 2 do
        result = import(dir)
      end
      assert_equal 15, result.messages_reused
      assert_equal 2, result.messages
      assert_equal message_with_ts("1709290000.000100"), message_with_ts("1709550060.000200").thread_root
      assert_equal 4, message_with_ts("1709290000.000100").replies_count
    end
  end

  test "a dry run prints the same summary and saves nothing" do
    result = nil
    assert_no_difference [ User, Channel, Message, Reaction, Mention, OrganizationMembership ].map { |model| -> { model.count } } do
      result = import(dry_run: true)
    end

    assert result.dry_run?
    assert result.summary.start_with?("Dry run: nothing was saved. A real run would do this:\nUsers: 1 created, 1 reused")
    assert_includes result.summary, "Messages: 15 imported (3 of them thread replies), 0 already imported"
    assert_equal import.summary, result.summary.lines.drop(1).join
  end

  test "a dry run's transaction lets go of each write's records, so its memory doesn't grow with the export" do
    held = []
    importer = SlackImport.new(organization: @organization, path: EXPORT, dry_run: true)
    importer.define_singleton_method(:write) do |&block|
      super(&block)
      held << ActiveRecord::Base.connection.current_transaction.records.to_a.size
    end
    importer.run

    assert_operator held.size, :>, 1
    assert_equal [ 0 ], held.uniq, "records the savepoints handed to the dry run's transaction"
    assert_includes importer.summary, "Messages: 15 imported (3 of them thread replies), 0 already imported"
  end

  test "with SQLite a dry run writes to a copy of the database, so it keeps nobody from writing" do
    skip "PostgreSQL lets others write during the dry run's transaction" unless ActiveRecord::Base.connection.adapter_name == "SQLite"

    database = ActiveRecord::Base.connection.raw_connection.filename("main")
    written = Set.new
    subscriber = ActiveSupport::Notifications.subscribe("sql.active_record") do |*, payload|
      written << payload[:connection].raw_connection.filename("main") if payload[:sql].start_with?("INSERT")
    end
    result = import(dry_run: true)
    ActiveSupport::Notifications.unsubscribe(subscriber)

    assert_includes result.summary, "Messages: 15 imported (3 of them thread replies), 0 already imported"
    assert_equal 1, written.size
    assert_not_equal database, written.first
    assert_not File.exist?(written.first), "the copy is deleted afterwards"
    assert_nil ActiveRecord::Base.connection_handler.retrieve_connection_pool("ActiveRecord::Base", shard: SlackImport::DRY_RUN_SHARD)
  end

  test "an existing user is matched by email and made a member; new users can't be told a password" do
    import

    assert @olive.member_of?(@organization)
    assert_equal "member", @olive.organization_membership_for(@organization).role
    ben = User.find_by!(email: "ben.slack@example.com")
    assert_equal "Ben Slack", ben.name
    assert ben.member_of?(@organization)
    assert_equal [ @olive, ben ].sort_by(&:id), channel.users.sort_by(&:id)
    assert_equal [ ben ], channel("engineering").users.to_a
  end

  test "the archived channel is archived and keeps its purpose as the description, else the topic" do
    import

    assert channel.public_channel?
    # As of its last message: the export doesn't say when it was archived
    assert_equal channel.messages.maximum(:created_at), channel.archived_at
    assert_operator channel.archived_at, :<, 1.year.ago
    assert_equal "Planning the next release", channel.description
    assert_nil channel("engineering").archived_at
    # No purpose, so its topic
    assert_equal "Builds", channel("engineering").description
  end

  test "the archived channel is read-only and left out of the sidebar, as other archived channels are" do
    import

    assert_not_includes @organization.channels.active, channel
    assert_includes @organization.channels.active, channel("engineering")
    assert channel.channel_memberships.exists?(user: @olive)
    assert_no_difference -> { channel.messages.count } do
      message = MessageCreationService.create(params: { content: "<div>Still here?</div>" }, user: @olive,
                                              channel: channel, organization: @organization)
      assert_equal [ Channel::ARCHIVED_ERROR ], message.errors.full_messages
    end
  end

  test "an archived channel with no messages is archived as of its creation in Slack" do
    with_export do |dir|
      channels = JSON.parse(File.read("#{dir}/channels.json"))
      channels << { "id" => "C009", "name" => "old-empty", "created" => 1600000000, "is_archived" => true, "members" => [ "U001" ] }
      File.write("#{dir}/channels.json", JSON.generate(channels))

      import(dir)
    end

    assert_equal Time.zone.at(1600000000), channel("old-empty").archived_at
  end

  test "a re-run never archives, unarchives or re-dates a channel" do
    import
    archived_at = channel.archived_at
    channel("engineering").update!(archived_at: 1.day.ago)

    with_export do |dir|
      File.write("#{dir}/release-planning/2024-03-04.json", JSON.generate([
        { type: "message", ts: "1709550000.000100", user: "U002", text: "A new day" }
      ]))
      import(dir)
    end
    assert_equal archived_at, channel.reload.archived_at
    assert channel("engineering").archived_at.present?

    # Unarchived in Parletto since: stays unarchived
    channel.update!(archived_at: nil)
    import
    assert_nil channel.reload.archived_at
  end

  test "messages keep their Slack time, order and formatting, with a mention for a known user" do
    import

    root = message_with_ts("1709290000.000100")
    assert_equal Time.zone.at(1709290000.0001r), root.created_at
    assert_equal @olive, root.user
    html = root.content.body.to_html
    assert_includes html, %(<a href="https://example.com/plan">the plan</a>)
    assert_includes html, "<strong>plan</strong>"
    assert_includes html, "<em>final</em>"
    assert_includes html, "text/x-mention"
    assert_equal "Hi @Ben Slack, the plan is at the plan & it's final", root.plain_text
    assert_equal [ "ben.slack@example.com" ], root.mentioned_users.map(&:email)
    assert_includes message_with_ts("1709380000.000300").content.body.to_html, "<code>v1.2</code>"
    assert_not root.edited?

    assert_equal channel.messages.order(:id).to_a, channel.messages.order(:created_at).to_a
    assert_equal channel.messages.maximum(:created_at), channel.reload.last_message_at
  end

  test "rich text: channel references, mentions of people who are not members, quotes, lists and entities" do
    import

    message = message_with_ts("1709380500.000800")
    html = message.content.body.to_html
    assert_includes html, "Notes for #engineering and #engineering, cc @Dana Gone @U777 @here"
    assert_includes html, "<blockquote>Ship it &amp; tell people<br>&lt;soon&gt;</blockquote>"
    assert_includes html, "<ul><li>first</li><li>second</li></ul>"
    assert_includes html, "<ol><li>one</li><li>two</li></ol>"
    assert_includes html, "<div>last line</div>"
    assert_not_includes html, "text/x-mention"
    assert_empty message.mentions
    assert_equal "Build is green, details in #release-planning", message_with_ts("1709460000.000100", "engineering").plain_text

    # A mention of a member in another channel is a mention there too
    thanks = message_with_ts("1709460060.000200", "engineering")
    assert_equal [ "ben.slack@example.com" ], thanks.mentioned_users.map(&:email)
  end

  test "thread replies land on their parent in Slack time; an edited reply is marked edited; a broadcast reply is also in the channel" do
    import

    root = message_with_ts("1709290000.000100")
    replies = root.replies.order(:created_at)
    assert_equal %w[1709290060.000200 1709290120.000210 1709290180.000220], replies.map(&:import_ref)
    assert_equal 3, root.reload.replies_count
    assert_equal [ Time.zone.at(1709290060.0002r), Time.zone.at(1709290120.00021r), Time.zone.at(1709290180.00022r) ],
                 replies.map(&:created_at)

    edited = message_with_ts("1709290120.000210")
    assert edited.edited?
    assert_equal Time.zone.at(1709290150r), edited.edited_at
    # Shown "(edited)" as in Slack; the export has no earlier versions
    assert MessagePresenter.present(edited, organization: @organization, viewer: @olive)[:edited]
    assert_empty MessageEdit.where(message: edited)

    assert message_with_ts("1709290180.000220").also_in_channel?
    assert_not message_with_ts("1709290060.000200").also_in_channel?
    assert_equal [ @olive.id, User.find_by!(email: "ben.slack@example.com").id, archived("U003").id ].sort,
                 ThreadParticipation.where(root_message: root).pluck(:user_id).sort
  end

  test "a reply whose parent is missing or deleted becomes a channel message with a note" do
    import

    [ "1709380360.000610", "1709380400.000700" ].each do |ts|
      message = message_with_ts(ts)
      assert message.root?
      assert message.plain_text.start_with?("Reply in a Slack thread whose first message is not in the export")
    end
    assert_includes message_with_ts("1709380400.000700").plain_text, "Following up on last month"
    assert_nil channel.messages.find_by(import_ref: "1709380300.000600"), "the tombstone is skipped"
  end

  test "files become a line with the name, or a link for an external file" do
    import

    assert_equal "📎 notes.pdf (not imported: Slack file)", message_with_ts("1709380200.000500").plain_text
    spec = message_with_ts("1709380600.000900")
    html = spec.content.body.to_html
    assert_includes html, %(📎 <a href="https://docs.example.com/spec">Spec doc</a>)
    assert_includes spec.plain_text, "Spec here"
    assert_includes spec.plain_text, "📎 A file (not imported: deleted or hidden in Slack)"
  end

  test "deleted users and users without an email post under archived accounts that can't sign in" do
    import

    dana = archived("U003")
    gus = archived("U004")
    connie = archived("U888")
    [ [ dana, "Dana Gone" ], [ gus, "Gus Guest" ], [ connie, "Connie Connect" ] ].each do |user, name|
      assert_equal name, user.name
      assert user.deleted?
      assert_not user.member_of?(@organization)
      assert_nil User.authenticate_by(email: user.email, password: "anything")
    end
    assert_nil User.find_by(email: "dana.gone@example.com"), "a deleted Slack user's email gets no account"
    assert_nil User.find_by(name: "Never Posted"), "nobody who never posted or reacted gets an account"
    assert_equal dana, message_with_ts("1709290120.000210").user
    assert_equal dana, message_with_ts("1709460000.000100", "engineering").user
    assert_equal gus, message_with_ts("1709380500.000800").user
    assert_equal connie, message_with_ts("1709380700.001000").user
  end

  test "bot messages are app messages under the bot's name; unknown people post as one Slack import placeholder" do
    import
    import

    bot_message = message_with_ts("1709380100.000400")
    assert_equal "deploybot", bot_message.app_name
    assert_equal "deploybot", bot_message.author_name
    placeholder = bot_message.user
    assert_equal "Slack import", placeholder.name
    assert_equal placeholder, message_with_ts("1709380800.001100").user
    assert_nil message_with_ts("1709380800.001100").app_name
    assert_equal 1, User.where(name: "Slack import").count
    assert placeholder.deleted?
    assert_not placeholder.member_of?(@organization)
    assert_nil User.authenticate_by(email: placeholder.email, password: "anything")
  end

  test "a message pinned in Slack is pinned quietly, by the placeholder when its author is not a member" do
    Pin.stub(:broadcast_change, ->(**) { flunk "broadcast a pin" }) { import }

    pinned = message_with_ts("1709380500.000800")
    pin = channel.pins.sole
    assert_equal pinned, pin.message
    # Gus has no email, so he posts under an archived account and is no member
    assert_equal "Slack import", pin.pinned_by.name
    assert_equal pinned.created_at, pin.created_at
    # No "pinned a message" line: the pinned_item event is skipped
    assert_equal [ Message::MESSAGE_KIND ], channel.messages.distinct.pluck(:kind)
  end

  test "a pin is skipped when the message can't be stored or its pinned_to names another conversation" do
    with_export do |dir|
      File.write("#{dir}/engineering/2024-03-05.json", JSON.generate([
        { type: "message", ts: "1709600000.000100", user: "U002", text: "x" * 50_000, pinned_to: [ "C002" ] },
        { type: "message", ts: "1709600060.000200", user: "U002", text: "elsewhere", pinned_to: [ "C001" ] },
        { type: "message", ts: "1709600120.000300", user: "U002", text: "pinned here", pinned_to: [ "C002" ] }
      ]))

      result = import(dir)

      assert_equal 2, result.pins
      # The two above and release-planning's pinned_item
      assert_equal 3, result.counts[:pins]
      engineering_pin = channel("engineering").pins.sole
      assert_equal message_with_ts("1709600120.000300", "engineering"), engineering_pin.message
      # Ben is a member of #engineering
      assert_equal "ben.slack@example.com", engineering_pin.pinned_by.email
    end
  end

  test "a second run doesn't pin again a message unpinned in Parletto since" do
    import
    channel.pins.destroy_all

    assert_no_difference -> { Pin.count } do
      import
    end
  end

  test "reactions: duplicates merge, archived reactors count, bots and unknown reactors and emoji are skipped" do
    import

    root = message_with_ts("1709290000.000100")
    assert_equal [ [ "👀", archived("U003").email ], [ "👍", "ben.slack@example.com" ] ],
                 root.reactions.map { |r| [ r.emoji, r.user.email ] }.sort
    assert_equal root.created_at, root.reactions.first.created_at
    tada = message_with_ts("1709460060.000200", "engineering").reactions
    assert_equal [ [ "🎉", "ben.slack@example.com" ] ], tada.map { |r| [ r.emoji, r.user.email ] }
  end

  test "a reaction with a custom emoji the organization has under the same name comes over as that emoji" do
    @organization.custom_emojis.create!(name: "partyparrot", created_by: @olive)
    with_export do |dir|
      File.write("#{dir}/engineering/2024-03-06.json", JSON.generate([
        { type: "message", ts: "1709700000.000100", user: "U002", text: "shipped", reactions: [
          { name: "partyparrot", users: [ "U002" ], count: 1 },
          { name: "PartyParrot", users: [ "U002", "U003" ], count: 2 },
          { name: "partyparrot::skin-tone-3", users: [ "U003" ], count: 1 },
          { name: "unknownthing", users: [ "U002", "U003" ], count: 2 },
          { name: "+1", users: [ "U002" ], count: 1 }
        ] }
      ]))

      result = import(dir)

      reactions = message_with_ts("1709700000.000100", "engineering").reactions
      assert_equal [ [ ":partyparrot:", "ben.slack@example.com" ], [ ":partyparrot:", archived("U003").email ],
                     [ "👍", "ben.slack@example.com" ] ],
                   reactions.map { |r| [ r.emoji, r.user.email ] }.sort
      assert reactions.all?(&:valid?)
      # The fixture's one, and unknownthing by two people
      assert_equal 3, result.counts[:unknown_emoji]
      assert_equal 0, CustomEmoji.where(name: "unknownthing").count
    end
  end

  test "a custom emoji of another organization doesn't match" do
    organizations(:one).custom_emojis.create!(name: "partyparrot", created_by: @olive)
    with_export do |dir|
      File.write("#{dir}/engineering/2024-03-06.json", JSON.generate([
        { type: "message", ts: "1709700000.000100", user: "U002", text: "shipped",
          reactions: [ { name: "partyparrot", users: [ "U002" ], count: 1 } ] }
      ]))

      result = import(dir)

      assert_empty message_with_ts("1709700000.000100", "engineering").reactions
      assert_equal 2, result.counts[:unknown_emoji]
    end
  end

  test "imported channels are read for everyone" do
    import

    channel.channel_memberships.each do |membership|
      assert_equal 0, membership.unread_count
      assert membership.last_read_at.present?
    end
    assert_equal 0, ThreadParticipation.where(root_message: message_with_ts("1709290000.000100")).sum(:unread_count)
  end

  test "an existing channel with the same name in another case is reused" do
    existing = @organization.channels.create!(name: "Release-Planning", kind: :public_channel)

    result = import

    assert_equal 1, result.channels_created
    assert_equal 1, result.channels_reused
    assert_equal 13, existing.messages.count
    assert_nil existing.reload.archived_at
  end

  # A channel Parletto rejects partway, after its first messages were committed
  class FailingImport < SlackImport
    def import_messages(channel, entries)
      super
      raise ActiveRecord::RecordInvalid if channel.name == "broken"
    end
  end

  # Before its first message is committed
  class FailingSetupImport < SlackImport
    def add_channel_members(channel, slack_ids)
      super
      raise ActiveRecord::RecordInvalid if channel.name == "broken"
    end
  end

  def with_broken_channel
    with_export do |dir|
      channels = JSON.parse(File.read("#{dir}/channels.json"))
      channels.unshift(channels.first.merge("id" => "C003", "name" => "broken", "is_archived" => false))
      File.write("#{dir}/channels.json", JSON.generate(channels))
      FileUtils.mkdir("#{dir}/broken")
      File.write("#{dir}/broken/2024-03-01.json", JSON.generate([
        { type: "message", ts: "1", user: "U003", text: "ok" },
        { type: "message", ts: "2", user: "U999", text: "who" }
      ]))
      yield dir
    end
  end

  test "a channel that can't be created is rolled back on its own and the import goes on, with accounts first made there made again" do
    with_broken_channel do |dir|
      result = FailingSetupImport.new(organization: @organization, path: dir).run

      assert_equal 13, channel.messages.count
      assert_equal "Record invalid", result.channel_errors["broken"]
      assert_includes result.summary, "Channel #broken not imported: Record invalid"
      assert_includes result.summary, "Channels: 2 created, 0 already imported"
      assert_includes result.summary, "Messages: 15 imported"
      assert_nil @organization.channels.find_by(name: "broken")
      assert archived("U003").persisted?
      assert_equal 3, result.archived_created
      assert_equal "Slack import", message_with_ts("1709380800.001100").user.name
    end
  end

  test "a channel that fails partway keeps the messages it committed, read, and the import goes on" do
    with_broken_channel do |dir|
      result = FailingImport.new(organization: @organization, path: dir).run

      assert_equal 13, channel.messages.count
      assert_equal 2, channel("broken").messages.count
      assert_equal "Record invalid", result.channel_errors["broken"]
      assert_includes result.summary,
                      "Channel #broken stopped partway, with 2 of its messages saved: Record invalid. Run the import again to add the rest."
      assert_includes result.summary, "Channels: 3 created, 0 already imported"
      assert_includes result.summary, "Messages: 17 imported"
      assert_equal 0, channel("broken").channel_memberships.where.not(unread_count: 0).count
      assert_equal 3, result.archived_created
    end
  end

  test "a broken message never stops the import" do
    with_export do |dir|
      File.write("#{dir}/engineering/2024-03-05.json", JSON.generate([
        { type: "message", user: "U002", text: "no ts" },
        { type: "message", ts: "1709600000.000100", user: "U002", text: "x" * 50_000 },
        { type: "message", ts: "1709600060.000200", user: "U002", text: "  " },
        { type: "message", ts: "1709600120.000300", user: "U002", text: "odd files", files: [ "not a hash" ],
          reactions: [ "not a hash", { name: "+1" } ] },
        { type: "message", ts: "1709600180.000400", subtype: "bot_message", text: "", attachments: [
          { fallback: "Build 12 passed", title: "Build 12", text: "All green" }
        ] }
      ]))

      result = import(dir)

      assert_empty result.channel_errors
      assert_equal 1, result.counts[:non_messages]
      assert_equal 1, result.counts[:unstorable]
      assert_equal 1, result.counts[:empty_messages]
      assert_equal "odd files", message_with_ts("1709600120.000300", "engineering").plain_text
      bot = message_with_ts("1709600180.000400", "engineering")
      assert_equal "Build 12\nAll green", bot.plain_text
      assert_equal "Slack bot", bot.app_name
    end
  end

  test "a path that is not an export raises a clear error" do
    error = assert_raises(SlackImport::Error) { import(Rails.root.join("tmp/no-such-export")) }
    assert_match(/no-such-export does not exist. Pass the Slack export zip, or the folder it unzips to./, error.message)
  end

  # --- Copying files (SLACK_IMPORT_FILES=1). No real network: FileCopy gets
  # fake connections that serve @downloads (url => response or error). ---

  NOTES_URL = "https://files.slack.com/files-pri/T0-F001/notes.pdf".freeze
  NOTES_TS = "1709380200.000500".freeze
  PDF = "%PDF-1.4 notes".b.freeze

  class FakeResponse
    def initialize(code:, headers: {}, chunks: [])
      @code = code
      @headers = headers.transform_keys(&:downcase)
      @chunks = chunks
    end

    def code = @code.to_s
    def [](name) = @headers[name.downcase]

    def read_body
      @chunks.each { |chunk| yield chunk }
    end
  end

  class FakeConnection
    def initialize(page, requests)
      @page = page
      @requests = requests
    end

    def start
      yield self
    end

    def request(request)
      @requests << request
      raise @page if @page.is_a?(Exception)

      yield @page
    end
  end

  def pdf_page(body = PDF)
    FakeResponse.new(code: 200, headers: { "Content-Type" => "application/pdf" }, chunks: [ body ])
  end

  def file_copy(token: nil, max_bytes: ApplicationConstants::MAX_FILE_SIZE)
    @requests ||= []
    SlackImport::FileCopy.new(organization: @organization, token: token, max_bytes: max_bytes, connection_factory: lambda { |uri|
      page = @downloads.fetch(uri.to_s) { raise "unexpected request to #{uri}" }
      FakeConnection.new(page, @requests)
    })
  end

  def import_files(path = EXPORT, **options)
    import(path, file_copy: file_copy(**options.extract!(:token, :max_bytes)), **options)
  end

  def copied_blobs(message)
    message.reload.content.embeds.map(&:blob)
  end

  test "with SLACK_IMPORT_FILES a file uploaded to Slack is copied into its message, as an attachment" do
    @downloads = { NOTES_URL => pdf_page }
    result = nil
    assert_difference -> { ActiveStorage::Blob.count } => 1 do
      result = import_files
    end

    message = message_with_ts(NOTES_TS)
    blob = copied_blobs(message).sole
    assert_equal "notes.pdf", blob.filename.to_s
    assert_equal "application/pdf", blob.content_type
    assert_equal PDF, blob.download
    assert_equal "F001", blob.metadata["slack_file_id"]
    assert_equal @olive.id, blob.metadata["uploaded_by_id"]
    assert_match %r{\Aorganizations/#{@organization.id}/files/\w+\.pdf\z}, blob.key
    html = message.content.body.to_html
    assert_includes html, %(sgid="#{blob.attachable_sgid}")
    assert_not_includes message.plain_text, "not imported"
    # No token: none is sent
    assert_nil @requests.sole["Authorization"]

    assert_equal 1, result.files_copied
    assert_includes result.summary, "Files copied: 1, 0 already copied"
    # The external link and the hidden file are as before
    assert_includes result.summary, "Files not imported (a line with the file name or link instead): 2"
    spec = message_with_ts("1709380600.000900")
    assert_includes spec.content.body.to_html, %(📎 <a href="https://docs.example.com/spec">Spec doc</a>)
    assert_includes spec.plain_text, "📎 A file (not imported: deleted or hidden in Slack)"
  end

  test "the copy reads url_private_download first, and sends SLACK_TOKEN only when the link has no token of its own" do
    with_export do |dir|
      day = Pathname(dir).join("release-planning/2024-03-02.json")
      day.write(day.read.sub(%("url_private": "#{NOTES_URL}"),
                             %("url_private": "#{NOTES_URL}", "url_private_download": "#{NOTES_URL}?download=1", "mimetype": "application/pdf")))
      @downloads = { "#{NOTES_URL}?download=1" => pdf_page }
      result = import_files(dir, token: "xoxp-secret-token")

      assert_equal "Bearer xoxp-secret-token", @requests.sole["Authorization"]
      assert_equal 1, result.files_copied
      assert_not_includes result.summary, "xoxp"
    end
  end

  test "SLACK_TOKEN is not sent with a link that carries a token, nor to a host other than Slack's" do
    with_export do |dir|
      day = Pathname(dir).join("release-planning/2024-03-02.json")
      day.write(day.read.sub(NOTES_URL, "#{NOTES_URL}?t=xoxe-from-the-export"))
      @downloads = { "#{NOTES_URL}?t=xoxe-from-the-export" => FakeResponse.new(code: 302, headers: { "Location" => "https://cdn.example.com/notes.pdf" }),
                     "https://cdn.example.com/notes.pdf" => pdf_page }
      import_files(dir, token: "xoxp-secret-token")

      assert_equal 2, @requests.size, "follows the redirect"
      assert_equal [ nil, nil ], @requests.map { |request| request["Authorization"] }
      assert_equal PDF, copied_blobs(message_with_ts(NOTES_TS)).sole.download
    end
  end

  test "a file over the upload size limit is not downloaded and keeps its line, with the reason" do
    @downloads = {}
    result = nil
    assert_no_difference -> { ActiveStorage::Blob.count } do
      result = import_files(max_bytes: 50_000) # the export says 52,344 bytes
    end

    assert_empty @requests
    assert_equal "📎 notes.pdf (not imported: Slack file, too large)", message_with_ts(NOTES_TS).plain_text
    assert_includes result.summary, "Files not copied (a line with the file name and the reason instead): 1 (1 too large)"
    assert_not_includes result.summary, "Files not imported (a line with the file name or link instead): 3"
  end

  test "a download that turns out larger than the limit is stopped and not stored" do
    @downloads = { NOTES_URL => pdf_page("x" * 60_000) }
    with_export do |dir|
      day = Pathname(dir).join("release-planning/2024-03-02.json")
      day.write(day.read.sub(%("size": 52344, ), ""))
      assert_no_difference -> { ActiveStorage::Blob.count } do
        import_files(dir, max_bytes: 50_000)
      end
    end

    assert_equal "📎 notes.pdf (not imported: Slack file, too large)", message_with_ts(NOTES_TS).plain_text
  end

  test "a file the upload policy refuses keeps its line, with the reason" do
    policy = DenyingPolicy.new("Over your plan's storage")
    @downloads = {}
    result = with_upload_policy(policy) { import_files }

    assert_equal :slack_import, policy.calls.sole.last[:kind]
    assert_equal 52_344, policy.calls.sole.last[:byte_size]
    assert_equal "📎 notes.pdf (not imported: Slack file, refused by the upload policy)", message_with_ts(NOTES_TS).plain_text
    assert_includes result.summary, "Files not copied (a line with the file name and the reason instead): 1 (1 refused by the upload policy)"
  end

  test "a 403 keeps the line with the reason; each re-run tries again and replaces the line once the file comes" do
    {
      FakeResponse.new(code: 403) => "no access",
      FakeResponse.new(code: 200, headers: { "Content-Type" => "text/html" }, chunks: [ "<html>Sign in</html>" ]) => "no access",
      FakeResponse.new(code: 404) => "not found",
      Net::OpenTimeout.new => "timed out",
      FakeResponse.new(code: 500) => "download failed"
    }.each do |page, reason|
      @downloads = { NOTES_URL => page }
      result = nil
      assert_no_difference -> { ActiveStorage::Blob.count } do
        result = import_files
      end

      assert_equal "📎 notes.pdf (not imported: Slack file, #{reason})", message_with_ts(NOTES_TS).plain_text
      assert_includes result.summary, "Files not copied (a line with the file name and the reason instead): 1 (1 #{reason})"
      assert_includes result.summary, "Files copied: 0, 0 already copied"
    end

    @downloads = { NOTES_URL => pdf_page }
    result = import_files
    message = message_with_ts(NOTES_TS)
    assert_equal "notes.pdf", copied_blobs(message).sole.filename.to_s
    assert_not_includes message.plain_text, "not imported"
    assert_includes result.summary, "Files copied: 1, 0 already copied"
    assert_not_includes result.summary, "Files not copied"
    assert_not_includes result.summary, "Nothing new"
  end

  test "a re-run never copies a file twice" do
    @downloads = { NOTES_URL => pdf_page }
    import_files
    @requests.clear

    result = nil
    assert_no_difference [ -> { ActiveStorage::Blob.count }, -> { ActiveStorage::Attachment.count }, -> { Message.count } ] do
      result = import_files
    end

    assert_empty @requests
    assert_equal 1, copied_blobs(message_with_ts(NOTES_TS)).size
    assert_includes result.summary, "Files copied: 0, 1 already copied"
    assert_includes result.summary, "Nothing new: everything in this export was imported before."
  end

  test "a re-run with SLACK_IMPORT_FILES copies the files into messages an earlier run imported without them" do
    import
    message = message_with_ts(NOTES_TS)
    updated_at = message.updated_at

    @downloads = { NOTES_URL => pdf_page }
    result = import_files

    message.reload
    assert_equal "notes.pdf", copied_blobs(message).sole.filename.to_s
    assert_not_includes message.plain_text, "not imported"
    assert_equal updated_at, message.updated_at
    assert_equal 0, result.messages
    assert_includes result.summary, "Files copied: 1, 0 already copied"
  end

  test "without SLACK_IMPORT_FILES nothing is downloaded and files stay a line" do
    result = nil
    assert_no_difference -> { ActiveStorage::Blob.count } do
      result = import
    end

    assert_equal "📎 notes.pdf (not imported: Slack file)", message_with_ts(NOTES_TS).plain_text
    assert_not_includes result.summary, "Files copied"
    assert_not_includes result.summary, "Files not copied"
    assert_includes result.summary, "Files not imported (a line with the file name or link instead): 3"
  end

  test "a dry run with SLACK_IMPORT_FILES downloads nothing and counts the files it would copy" do
    @downloads = {}
    result = nil
    assert_no_difference -> { ActiveStorage::Blob.count } do
      result = import_files(dry_run: true)
    end

    assert_empty @requests
    assert_includes result.summary, "Files to copy (a dry run downloads nothing): 1"
    assert_includes result.summary, "Files not imported (a line with the file name or link instead): 2"
  end
end
