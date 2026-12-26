require "test_helper"

# SlackImport of private channels (groups.json), on the small export in
# test/fixtures/files/slack_export_private. Users: Olive (has a Parletto
# account), Ben and Cara with emails, and Dana (deleted). #general has one
# message. groups.json: #secret-plans (Olive, Ben and Dana; a thread, a
# reaction, a pin, a file and a mention), #old-board (archived, Ben and Cara, a
# topic and no purpose, made by Dana), #ghosts (only Dana, so skipped),
# #design (Cara), and a group DM of Olive, Ben and Cara listed the way older
# exports list them (is_mpim), with no mpims.json.
class SlackImportPrivateTest < ActionDispatch::IntegrationTest
  EXPORT = Rails.root.join("test/fixtures/files/slack_export_private")
  PASSWORD = "parletto-demo-42".freeze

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

  def channel(name)
    @organization.channels.find_by!(name: name)
  end

  def texts(channel)
    channel.messages.where(thread_root_id: nil).order(:created_at).map(&:plain_text)
  end

  def with_export
    Dir.mktmpdir do |dir|
      FileUtils.cp_r("#{EXPORT}/.", dir)
      yield dir
    end
  end

  test "private channels come over private, with only their mapped members, archived state, messages and threads" do
    result = nil
    # #general, three private channels and the group DM
    assert_difference -> { Channel.count } => 5, -> { Message.count } => 7, -> { Reaction.count } => 1,
                      -> { Mention.count } => 1 do
      result = import
    end

    ben = user("ben.slack@example.com")
    cara = user("cara.slack@example.com")
    assert_equal 1, result.channels_created
    assert_equal 3, result.private_created
    assert_equal 1, result.dms_created
    assert_equal 7, result.messages
    assert_equal 1, result.replies
    assert_equal({ memberless_private: 1, joins: 1, files: 1, pins: 1 }, result.counts.to_h)
    assert_equal 1, result.pins
    assert_empty result.channel_errors
    # Dana posted in #secret-plans
    assert_equal 1, result.archived_created

    plans = channel("secret-plans")
    assert plans.private_channel?
    assert_nil plans.archived_at
    assert_equal "Plans nobody else sees", plans.description
    assert_equal "G001", plans.import_ref
    assert_equal @olive, plans.created_by
    # Dana is deleted in Slack, so not a member
    assert_equal [ @olive, ben ].map(&:id).sort, plans.channel_memberships.pluck(:user_id).sort
    assert_equal [ "The plan", "Notes for @Ben Slack\n📎 plan.pdf (not imported: Slack file)" ], texts(plans)
    root = plans.messages.find_by!(import_ref: "1709600100.000100")
    reply = plans.messages.find_by!(import_ref: "1709600160.000200")
    assert_equal root, reply.thread_root
    assert_equal ben, reply.user
    assert_equal [ [ ben.id, "👀" ] ], root.reactions.pluck(:user_id, :emoji)
    assert_equal [ ben.id ], plans.messages.find_by!(import_ref: "1709600220.000300").mentions.pluck(:user_id)
    # Pinned by its author, a member, at the message's time
    pin = plans.pins.sole
    assert_equal [ root, @olive, root.created_at ], [ pin.message, pin.pinned_by, pin.created_at ]
    assert plans.channel_memberships.all? { |membership| membership.unread_count.zero? }

    board = channel("old-board")
    assert board.private_channel?
    assert board.archived_at.present?
    assert_equal "Board stuff", board.description
    assert_nil board.created_by, "its Slack creator is not a member"
    assert_equal [ ben, cara ].map(&:id).sort, board.channel_memberships.pluck(:user_id).sort

    assert channel("design").private_channel?
    assert_equal cara, channel("design").created_by
    assert_nil @organization.channels.find_by(name: "ghosts")

    group = @organization.channels.direct_messages.with_exact_members([ @olive, ben, cara ].map(&:id)).first!
    assert_equal [ "Lunch?" ], texts(group)
    assert_equal 0, result.counts[:unlisted_folders]
  end

  test "a non-member can't see an imported private channel or its messages; a member can" do
    import
    plans = channel("secret-plans")
    cara = user("cara.slack@example.com")
    ben = user("ben.slack@example.com")
    [ cara, ben ].each { |member| member.update!(password: PASSWORD, password_confirmation: PASSWORD) }

    log_in_as cara
    get api_v1_organizations_path, as: :json
    get api_v1_channel_path(plans), as: :json
    assert_response :not_found
    get api_v1_channel_messages_path(plans), as: :json
    assert_response :not_found
    get search_api_v1_channels_path, params: { q: "secret" }, as: :json
    assert_response :success
    assert_not_includes response.body, "secret-plans"
    get api_v1_channels_path, as: :json
    assert_not_includes response.parsed_body["channels"].map { |c| c["name"] }, "secret-plans"
    assert_includes response.parsed_body["channels"].map { |c| c["name"] }, "design"

    delete session_path
    log_in_as ben
    get api_v1_organizations_path, as: :json
    get api_v1_channel_messages_path(plans), as: :json
    assert_response :success
    assert_includes response.body, "Notes for"
  end

  test "the summary has a private channels line and the skips in the documented wording" do
    assert_equal <<~SUMMARY.chomp, import.summary
      Users: 2 created, 1 reused
      Archived accounts (deleted in Slack or without an email, can't sign in): 1 created, 0 reused
      Channels: 1 created, 0 already imported, 0 matched to an existing channel by name
      Private channels: 3 created, 0 already imported, 0 matched to an existing private channel by name
      DMs and group DMs: 1 created, 0 already there
      Messages: 7 imported (1 of them thread replies), 0 already imported
      Reactions: 1
      Pins: 1
      Files not imported (a line with the file name or link instead): 1
      Skipped joins and leaves: 1
      Skipped pins: 1
      Skipped private channels with nobody who became a member: 1
      Created users (send them an invitation or a link from bin/rails parletto:reset_password EMAIL=...):
        Ben Slack <ben.slack@example.com>
        Cara Slack <cara.slack@example.com>
    SUMMARY
  end

  test "a second run adds nothing and finds the private channels again by their Slack id, even renamed" do
    import
    channel("secret-plans").update!(name: "plans-renamed")

    result = nil
    counts = [ User, Channel, Message, Reaction, Mention, ChannelMembership, ThreadParticipation, Pin ]
    assert_no_difference counts.map { |model| -> { model.count } } do
      result = import
    end

    assert_equal 0, result.pins
    assert_equal 0, result.private_created
    assert_equal 3, result.private_already_imported
    assert_equal 7, result.messages_reused
    assert_includes result.summary, "Private channels: 0 created, 3 already imported, 0 matched to an existing private channel by name"
    assert_includes result.summary, "Nothing new: everything in this export was imported before."
  end

  test "a public channel with the name never gets the private messages: the private one is made as name-private" do
    public_design = @organization.channels.create!(name: "Design", kind: :public_channel)

    result = import

    assert_equal 0, public_design.messages.count
    private_design = channel("design-private")
    assert private_design.private_channel?
    assert_equal [ "New logo draft" ], texts(private_design)
    assert_equal 1, result.counts[:renamed_private]
    assert_includes result.summary, "Private channels renamed with -private (a public channel has their name): 1"

    # Found again by its Slack id
    assert_no_difference -> { Channel.count } do
      assert_equal 3, import.private_already_imported
    end
  end

  test "the -private name gets a number when that is taken too" do
    @organization.channels.create!(name: "design", kind: :public_channel)
    @organization.channels.create!(name: "design-private", kind: :public_channel)

    import

    assert channel("design-private-2").private_channel?
    assert_equal 0, channel("design-private").messages.count
  end

  test "an existing private channel with the name takes the messages and the Slack members" do
    existing = @organization.channels.create!(name: "secret-plans", kind: :private_channel)
    keeper = users(:two)
    @organization.organization_memberships.find_or_create_by!(user: keeper) { |membership| membership.role = "member" }
    ChannelMembership.create!(channel: existing, user: keeper)

    result = import

    assert_equal 1, result.private_reused
    assert_equal "G001", existing.reload.import_ref
    assert_equal [ "The plan", "Notes for @Ben Slack\n📎 plan.pdf (not imported: Slack file)" ], texts(existing)
    assert_includes existing.channel_memberships.pluck(:user_id), keeper.id
    assert_includes existing.channel_memberships.pluck(:user_id), @olive.id
    assert_includes result.summary, "Private channels: 2 created, 0 already imported, 1 matched to an existing private channel by name"
  end

  test "a dry run saves nothing and prints what a real run would" do
    result = nil
    assert_no_difference [ User, Channel, Message, ChannelMembership ].map { |model| -> { model.count } } do
      result = import(dry_run: true)
    end
    assert_includes result.summary, "Private channels: 3 created, 0 already imported"
  end

  test "an old export's group DM in groups.json is imported once when mpims.json lists it too" do
    with_export do |dir|
      File.write("#{dir}/mpims.json", JSON.generate([ { id: "G005", name: "mpdm-olive--ben--cara-1", members: %w[U001 U002 U003] } ]))

      result = import(dir)

      assert_equal 1, result.dms_created
      assert_equal 7, result.messages
    end
  end

  test "groups.json that can't be read is named, and entries with no name are skipped; the rest imports" do
    with_export do |dir|
      File.write("#{dir}/groups.json", "{ nope")
      result = import(dir)
      assert_equal 0, result.private_created
      assert_equal 1, result.channels_created
      assert_match(/^File groups.json skipped: not valid JSON \(.+\)$/, result.summary)
      # The private channels' folders, no longer listed
      assert_equal 5, result.counts[:unlisted_folders]
    end

    with_export do |dir|
      File.write("#{dir}/groups.json", JSON.generate([ { id: "G009" }, { id: "G010", name: "../general" },
                                                       { id: "G011", name: "gone", is_deleted: true, members: %w[U001] },
                                                       { id: "G001", name: "secret-plans", members: %w[U001] } ]))
      result = import(dir)
      assert_equal 1, result.private_created
      assert_equal 2, result.counts[:unreadable_entries]
      assert_equal 1, result.counts[:deleted_channels]
      assert_nil @organization.channels.find_by(name: "gone")
    end
  end
end
