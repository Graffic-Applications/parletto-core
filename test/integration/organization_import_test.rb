require "test_helper"

# PCORE-209: exports organization one with OrganizationExport and imports the
# file into organization two in the same database. Ana's email is changed in
# the file, so she stands for someone who has no account on the new server,
# while Test User One (test1@example.com) is matched by email.
class OrganizationImportTest < ActionDispatch::IntegrationTest
  setup do
    @source = organizations(:one)
    @target = organizations(:two)
    @owner = users(:one) # owner of organization one, not in organization two
    messages(:one).destroy # the fixture has no content, so it would be skipped and counted
    @ana = User.create!(name: "Ana Source", email: "ana.source@example.com", password: "password123",
                       password_confirmation: "password123")
    @source.organization_memberships.create!(user: @ana, role: "member")

    @general = @source.channels.create!(name: "General", kind: :public_channel, description: "Everything")
    @planning = @source.channels.create!(name: "Release planning", kind: :private_channel)
    [ @owner, @ana ].each { |user| user.ensure_membership_in(@general) }
    [ @owner, @ana ].each { |user| user.ensure_membership_in(@planning) }
    @dm = Channel.find_or_create_dm([ @owner.id, @ana.id ], @source)

    @root = post(@general, @owner, "Plan is ready\nsee <the doc> & comment", at: 3.days.ago)
    @reply = post(@general, @ana, "Looks good", at: 2.days.ago, root: @root)
    @root.reactions.create!(user: @ana, emoji: "👍")
    Pin.create!(message: @root, channel: @general, pinned_by: @ana)
    post(@planning, @ana, "Ship it Friday?", at: 1.day.ago)
    post(@dm, @owner, "Just between us", at: 1.hour.ago)

    @dir = Dir.mktmpdir
    @path = File.join(@dir, "parletto-test-organization-one.json")
    write_export { |export| export }
  end

  teardown do
    FileUtils.remove_entry(@dir) if @dir
  end

  def post(channel, user, text, at:, root: nil)
    channel.messages.create!(user: user, content: "<div>#{ERB::Util.html_escape(text).gsub("\n", "<br>")}</div>",
                             thread_root: root, created_at: at, updated_at: at)
  end

  def write_export
    export = JSON.parse(OrganizationExport.new(organization: @source, user: @owner, base_url: "https://app.parletto.com").to_json)
    export["members"].find { |m| m["email"] == @ana.email }["email"] = "ana@self-hosted.example"
    File.write(@path, JSON.generate(yield(export)))
  end

  def import(keep_owners: false)
    OrganizationImport.new(organization: @target, path: @path, keep_owners: keep_owners).run
  end

  def target_channel(name)
    @target.channels.find_by!(name: name)
  end

  def new_ana
    User.find_by!(email: "ana@self-hosted.example")
  end

  test "channels, members, roles, messages, a thread, a reaction and a pin come across" do
    result = nil
    assert_difference -> { User.count } => 1, -> { Message.count } => 4, -> { Reaction.count } => 1, -> { Pin.count } => 1 do
      result = import
    end

    assert_empty result.channel_errors
    assert_equal [ "ana@self-hosted.example" ], result.created_users.map(&:email)
    assert_equal 1, result.users_reused
    assert_equal [ @owner ], result.owners_demoted
    assert_equal "Ana Source", new_ana.name

    names = @target.channels.non_direct.pluck(:name)
    assert_includes names, "General"
    assert_includes names, "Release planning"
    assert target_channel("Release planning").private_channel?
    assert_equal "Everything", target_channel("General").description

    roles = @target.organization_memberships.includes(:user).to_h { |m| [ m.user.email, m.role ] }
    assert_equal "member", roles[@owner.email]
    assert_equal "member", roles["ana@self-hosted.example"]
    assert_equal "owner", roles[users(:two).email]

    general = target_channel("General")
    root = general.messages.find_by!(import_ref: "parletto:#{@root.id}")
    reply = general.messages.find_by!(import_ref: "parletto:#{@reply.id}")
    assert_equal @owner, root.user
    assert_equal "Plan is ready\nsee <the doc> & comment", root.plain_text
    assert_equal @root.created_at.to_i, root.created_at.to_i
    assert_equal root, reply.thread_root
    assert_equal new_ana, reply.user
    assert_equal 1, root.reload.replies_count
    assert_equal [ [ "👍", new_ana ] ], root.reactions.map { |r| [ r.emoji, r.user ] }
    assert_equal new_ana, root.pin.pinned_by
    assert_equal [ root ], general.pins.map(&:message)
  end

  test "private channels and DMs keep their members, mapped to the new accounts" do
    import

    assert_equal [ @owner, new_ana ].sort_by(&:id), target_channel("Release planning").users.sort_by(&:id)
    dm = @target.channels.direct_messages.with_exact_members([ @owner.id, new_ana.id ]).first
    assert dm
    assert_equal [ "Just between us" ], dm.messages.pluck(:plain_text)
  end

  test "a second run adds nothing" do
    import

    result = nil
    counts = [ User, Channel, Message, Reaction, Pin, ChannelMembership, OrganizationMembership, ThreadParticipation ]
    assert_no_difference counts.map { |model| -> { model.count } } do
      result = import
    end

    assert_empty result.created_users
    assert_equal 0, result.channels_created
    assert_equal 0, result.messages
    assert_equal 4, result.already_imported
  end

  test "imported channels are read for everyone" do
    import

    ChannelMembership.where(channel: @target.channels).where.not(channel: channels(:two)).find_each do |membership|
      assert_equal 0, membership.unread_count
      assert membership.last_read_at.present?
    end
  end

  test "owners stay owners with keep_owners" do
    result = import(keep_owners: true)

    assert_equal [ @owner ], result.owners_kept
    assert @owner.owner_of?(@target)
    assert_includes result.summary, "kept as owners"
  end

  test "attachments are counted and skipped, and an attachment-only message is skipped" do
    write_export do |export|
      message = export["messages"].find { |m| m["id"] == @reply.id }
      message["attachments"] = [ { "filename" => "plan.pdf", "download_url" => "https://app.parletto.com/x" } ]
      message["plain_text"] = ""
      export
    end

    result = import

    assert_equal 1, result.skipped["attachments (uploads are not in the export)"]
    assert_equal 1, result.skipped["messages with no text (attachments only)"]
    assert_nil Message.find_by(import_ref: "parletto:#{@reply.id}")
  end

  test "an export from a newer Parletto is refused before anything is imported" do
    write_export do |export|
      export["organization"]["parletto_version"] = "99.0.0"
      export
    end

    error = assert_no_difference -> { Message.count } do
      assert_raises(OrganizationImport::Error) { import }
    end
    assert_includes error.message, "exported by Parletto 99.0.0, which is newer than this server (#{Parletto::VERSION})"
  end

  test "a file that is not an export is refused" do
    File.write(@path, JSON.generate({ "hello" => "world" }))

    error = assert_raises(OrganizationImport::Error) { import }
    assert_includes error.message, "is not a Parletto organization export"
  end
end
