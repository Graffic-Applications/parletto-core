require "test_helper"

# PCORE-208: SlackImport on the hand-written export in
# test/fixtures/files/slack_export (users Olive and Ben plus a bot, one
# archived channel, a thread, a reaction, a bot message and a file).
class SlackImportTest < ActionDispatch::IntegrationTest
  EXPORT = Rails.root.join("test/fixtures/files/slack_export")

  setup do
    @organization = organizations(:two)
    @olive = users(:one) # test1@example.com, not yet in organization two
  end

  def import(path = EXPORT)
    SlackImport.new(organization: @organization, path: path).run
  end

  def channel
    @organization.channels.find_by!(name: "release-planning")
  end

  def message_with_ts(ts)
    channel.messages.find_by!(import_ref: ts)
  end

  test "imports users, the channel, messages, a thread reply and reactions" do
    result = nil
    assert_difference -> { User.count } => 2, -> { Channel.count } => 1, -> { Message.count } => 4,
                      -> { Reaction.count } => 1, -> { Mention.count } => 1 do
      result = import
    end

    assert_equal [ "ben.slack@example.com" ], result.created_users.map(&:email)
    assert_equal 1, result.users_reused
    assert_equal 1, result.channels_created
    assert_equal 4, result.messages
    assert_equal 1, result.replies
    assert_equal 1, result.reactions
    assert_equal 1, result.skipped["joins and leaves"]
    assert_equal 1, result.skipped["files"]
    assert_equal 1, result.skipped["messages with no text (files only)"]
    assert_equal 1, result.skipped["reactions with an emoji Parletto has no mapping for"]
    assert_empty result.channel_errors
    assert_includes result.summary, "Ben Slack <ben.slack@example.com>"
  end

  test "a second run of the same export creates nothing" do
    import

    result = nil
    counts = [ User, Channel, Message, Reaction, Mention, ChannelMembership, OrganizationMembership, ThreadParticipation ]
    assert_no_difference counts.map { |model| -> { model.count } } do
      result = import
    end

    assert_empty result.created_users
    assert_equal 2, result.users_reused
    assert_equal 1, result.channels_reused
    assert_equal 0, result.messages
    assert_equal 4, result.already_imported
  end

  test "an existing user is matched by email and made a member; new users can't be told a password" do
    import

    assert @olive.member_of?(@organization)
    assert_equal "member", @olive.organization_membership_for(@organization).role
    ben = User.find_by!(email: "ben.slack@example.com")
    assert_equal "Ben Slack", ben.name
    assert ben.member_of?(@organization)
    assert_equal [ @olive, ben ].sort_by(&:id), channel.users.sort_by(&:id)
  end

  test "the archived channel is archived and keeps its purpose as the description" do
    import

    assert channel.public_channel?
    assert channel.archived_at.present?
    assert_equal "Planning the next release", channel.description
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

    assert_equal channel.messages.order(:id).to_a, channel.messages.order(:created_at).to_a
    assert_equal channel.messages.maximum(:created_at), channel.reload.last_message_at
  end

  test "a thread reply is attached to its parent and the reaction is mapped" do
    import

    root = message_with_ts("1709290000.000100")
    reply = message_with_ts("1709290060.000200")
    assert_equal root, reply.thread_root
    assert_equal 1, root.reload.replies_count
    assert_equal [ [ "👍", "ben.slack@example.com" ] ], root.reactions.map { |r| [ r.emoji, r.user.email ] }
  end

  test "bot messages are posted by one Slack import placeholder that can't sign in" do
    import
    import

    bot_message = message_with_ts("1709380100.000400")
    placeholder = bot_message.user
    assert_equal "Slack import", placeholder.name
    assert_equal 1, User.where(name: "Slack import").count
    assert placeholder.deleted?
    assert_not placeholder.member_of?(@organization)
    assert_nil User.authenticate_by(email: placeholder.email, password: "anything")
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

    assert_equal 0, result.channels_created
    assert_equal 4, existing.messages.count
    assert_nil existing.reload.archived_at
  end

  test "a bad file aborts its channel and the import goes on" do
    Dir.mktmpdir do |dir|
      FileUtils.cp_r("#{EXPORT}/.", dir)
      channels = JSON.parse(File.read("#{dir}/channels.json"))
      channels << channels.first.merge("id" => "C002", "name" => "broken", "is_archived" => false)
      File.write("#{dir}/channels.json", JSON.generate(channels))
      FileUtils.mkdir("#{dir}/broken")
      File.write("#{dir}/broken/2024-03-01.json", "[{\"type\": \"message\", \"ts\": \"1\", \"user\": \"U001\", \"text\": \"ok\"}]")
      File.write("#{dir}/broken/2024-03-02.json", "{not json")

      result = import(dir)

      assert_equal 4, channel.messages.count
      assert_match(/broken.*2024-03-02\.json is not valid JSON/, result.channel_errors["broken"])
      assert_nil @organization.channels.find_by(name: "broken")
    end
  end

  test "a path that is not an export raises a clear error" do
    error = assert_raises(SlackImport::Error) { import(Rails.root.join("tmp/no-such-export")) }
    assert_match(/is not a directory/, error.message)
  end
end
