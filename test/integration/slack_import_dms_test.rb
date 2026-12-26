require "test_helper"

# SlackImport of DMs and group DMs, on the small export in
# test/fixtures/files/slack_export_dms. Users: Olive (has a Parletto account),
# Ben and Cara with emails, and Dana (deleted). #general has one message.
# dms.json: Olive and Ben (a reaction, a pin), Olive's DM with herself, Olive and
# Dana (deleted, so skipped), and Ben and Cara (no folder, so skipped).
# mpims.json: Olive, Ben and Cara (a thread, a mention).
class SlackImportDmsTest < ActionDispatch::IntegrationTest
  EXPORT = Rails.root.join("test/fixtures/files/slack_export_dms")

  setup do
    @organization = organizations(:two)
    @olive = users(:one) # test1@example.com, not yet in organization two
  end

  def import(path = EXPORT, **options)
    SlackImport.new(organization: @organization, path: path, **options).run
  end

  def user(email)
    User.find_by!(email: email)
  end

  def dm_of(*users)
    @organization.channels.direct_messages.where(self_dm_user_id: nil).with_exact_members(users.map(&:id)).first!
  end

  def texts(channel)
    channel.messages.order(:created_at).map { |message| message.content.to_plain_text.strip }
  end

  test "DMs, a self-DM and a group DM come over between the mapped accounts, with exact counts" do
    result = nil
    # #general, Olive and Ben, Olive's self-DM, and the group DM
    assert_difference -> { Channel.count } => 4, -> { Message.count } => 7, -> { Reaction.count } => 1,
                      -> { Mention.count } => 1 do
      result = import
    end

    ben = user("ben.slack@example.com")
    cara = user("cara.slack@example.com")
    assert_equal 1, result.channels_created
    assert_equal 3, result.dms_created
    assert_equal 0, result.dms_reused
    assert_equal 7, result.messages
    assert_equal 1, result.replies
    assert_equal({ unmapped_dms: 1, empty_dms: 1 }, result.counts.to_h)
    assert_empty result.channel_errors
    assert_equal 0, result.archived_created # Dana's DM was skipped, so she never posted

    dm = dm_of(@olive, ben)
    assert dm.dm?
    assert_equal [ "Hi Ben", "Hi Olive" ], texts(dm)
    assert_equal [ "1709600100.000100", "1709600160.000200" ], dm.messages.order(:created_at).pluck(:import_ref)
    assert_equal Time.zone.at(1709600100.0001r), dm.messages.order(:created_at).first.created_at
    assert_equal [ [ @olive.id, "👋" ] ], dm.messages.find_by!(import_ref: "1709600160.000200").reactions.pluck(:user_id, :emoji)
    assert_equal [ [ dm.messages.find_by!(import_ref: "1709600100.000100").id, @olive.id ] ], dm.pins.pluck(:message_id, :pinned_by_id)
    assert_equal 1, result.pins

    self_dm = @organization.channels.find_by!(self_dm_user_id: @olive.id)
    assert self_dm.dm?
    assert_equal [ @olive.id ], self_dm.channel_memberships.pluck(:user_id)
    assert_equal [ "Note to self: buy milk" ], texts(self_dm)

    group = dm_of(@olive, ben, cara)
    assert_equal [ "Lunch?", "Me too" ], group.messages.where(thread_root_id: nil).order(:created_at).map { |m| m.content.to_plain_text.strip }
    assert_equal [ cara.id ], group.messages.find_by!(import_ref: "1709600520.000300").mentions.pluck(:user_id)
    reply = group.messages.find_by!(import_ref: "1709600460.000200")
    assert_equal group.messages.find_by!(import_ref: "1709600400.000100"), reply.thread_root
    assert_equal cara, reply.user

    # Read for everyone, as imported channels are
    [ dm, self_dm, group ].each do |channel|
      assert channel.channel_memberships.all? { |membership| membership.unread_count.zero? }
    end
    # Dana (deleted) and Ben and Cara's empty DM made nothing
    assert_equal 3, @organization.channels.direct_messages.count
  end

  test "the summary has a DMs line and the skips in the documented wording" do
    summary = import.summary

    assert_equal <<~SUMMARY.chomp, summary
      Users: 2 created, 1 reused
      Archived accounts (deleted in Slack or without an email, can't sign in): 0 created, 0 reused
      Channels: 1 created, 0 already imported, 0 matched to an existing channel by name
      DMs and group DMs: 3 created, 0 already there
      Messages: 7 imported (1 of them thread replies), 0 already imported
      Reactions: 1
      Pins: 1
      Skipped DMs and group DMs with someone who is not a member (deleted, a bot, no email or not in users.json): 1
      Skipped DMs and group DMs with no folder of messages in the export: 1
      Created users (send them an invitation or a link from bin/rails parletto:reset_password EMAIL=...):
        Ben Slack <ben.slack@example.com>
        Cara Slack <cara.slack@example.com>
    SUMMARY
  end

  test "a second run adds nothing and finds the DMs again by their members" do
    import

    result = nil
    counts = [ User, Channel, Message, Reaction, Mention, ChannelMembership, ThreadParticipation ]
    assert_no_difference counts.map { |model| -> { model.count } } do
      result = import
    end

    assert_equal 0, result.dms_created
    assert_equal 3, result.dms_reused
    assert_equal 0, result.messages
    assert_equal 7, result.messages_reused
    assert_includes result.summary, "DMs and group DMs: 0 created, 3 already there"
    assert_includes result.summary, "Nothing new: everything in this export was imported before."
  end

  test "an existing DM and self-DM get the imported messages, next to what was there" do
    ben = User.create!(name: "Ben Here", email: "ben.slack@example.com", password: "Slack-dm-import-9", password_confirmation: "Slack-dm-import-9")
    [ @olive, ben ].each { |member| @organization.organization_memberships.create!(user: member, role: "member") }
    dm = Channel.find_or_create_dm([ @olive.id, ben.id ], @organization)
    dm.messages.create!(user: ben, content: "Already here")
    self_dm = Channel.find_or_create_self_dm(@olive.id, @organization)

    result = nil
    # #general and the group DM
    assert_difference -> { Channel.count } => 2 do
      result = import
    end

    assert_equal 1, result.dms_created
    assert_equal 2, result.dms_reused
    assert_equal [ "Hi Ben", "Hi Olive", "Already here" ], texts(dm)
    assert_equal [ "Note to self: buy milk" ], texts(self_dm)
  end

  test "Olive's one-member DM with a leaver is not her self-DM" do
    leaver = User.create!(name: "Leaver", email: "leaver@example.com", password: "Slack-dm-import-9", password_confirmation: "Slack-dm-import-9")
    @organization.organization_memberships.create!(user: @olive, role: "member")
    left = Channel.find_or_create_dm([ @olive.id, leaver.id ], @organization)
    left.channel_memberships.where(user: leaver).delete_all

    import

    self_dm = @organization.channels.find_by!(self_dm_user_id: @olive.id)
    assert_not_equal left, self_dm
    assert_equal 0, left.messages.count
    assert_equal [ "Note to self: buy milk" ], texts(self_dm)
  end

  test "a dry run saves nothing and prints what a real run would" do
    result = nil
    assert_no_difference [ User, Channel, Message, ChannelMembership ].map { |model| -> { model.count } } do
      result = import(dry_run: true)
    end
    assert_includes result.summary, "DMs and group DMs: 3 created, 0 already there"
  end

  test "a group DM folder named after its id, members listed twice, and unreadable entries" do
    Dir.mktmpdir do |dir|
      FileUtils.cp_r("#{EXPORT}/.", dir)
      FileUtils.mv("#{dir}/mpdm-olive--ben--cara-1", "#{dir}/G001")
      File.write("#{dir}/dms.json", JSON.generate([ { id: "D002", members: %w[U001 U001] }, { members: %w[U001] }, "D9" ]))

      result = import(dir)

      assert_equal 2, result.dms_created
      assert_equal 2, result.counts[:unreadable_entries]
      # Olive's self-DM and the group DM, in its folder named G001
      assert_equal "Lunch?", texts(@organization.channels.find_by!(self_dm_user_id: nil, kind: :dm)).first
      # D001 and D003, no longer in dms.json
      assert_equal 2, result.counts[:unlisted_folders]
    end
  end

  test "dms.json or mpims.json that can't be read is named and the rest imports" do
    Dir.mktmpdir do |dir|
      FileUtils.cp_r("#{EXPORT}/.", dir)
      File.write("#{dir}/mpims.json", "{ nope")
      File.write("#{dir}/dms.json", JSON.generate({ id: "D001" }))

      result = import(dir)

      assert_equal 0, result.dms_created
      assert_equal 1, result.channels_created
      assert_match(/\AFile mpims.json skipped: not valid JSON \(.+\)\z/, result.summary.lines.grep(/mpims/).first.chomp)
      assert_includes result.summary, "File dms.json skipped: not a list"
    end
  end
end
