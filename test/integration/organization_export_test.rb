require "test_helper"

# An owner's export holds what they can read, and nothing from the
# private channels and DMs they are not a member of.
class OrganizationExportTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("export-owner@example.com", "Export Owner")
    @ana = create_user("export-ana@example.com", "Ana")
    @ben = create_user("export-ben@example.com", "Ben")
    @organization = create_organization("Export Org")
    OrganizationMembership.create!(user: @ana, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @ben, organization: @organization, role: "member")

    @public = Channel.create!(name: "export-public", organization: @organization, created_by: @ana,
                              description: "Everything public")
    @private_in = private_channel("export-private-in", @user, @ana)
    @private_out = private_channel("export-private-out", @ana, @ben)
    @own_dm = Channel.find_or_create_dm([ @user.id, @ana.id ], @organization)
    @foreign_dm = Channel.find_or_create_dm([ @ana.id, @ben.id ], @organization)

    @public_message = Message.create!(user: @ana, channel: @public, content: "<div>Hello public</div>")
    @reply = Message.create!(user: @user, channel: @public, thread_root: @public_message, content: "<div>A reply</div>")
    @private_in_message = Message.create!(user: @user, channel: @private_in, content: "<div>Inner circle</div>")
    @private_out_message = Message.create!(user: @ana, channel: @private_out, content: "<div>Secret plans</div>")
    @own_dm_message = Message.create!(user: @ana, channel: @own_dm, content: "<div>Hi owner</div>")
    @foreign_dm_message = Message.create!(user: @ben, channel: @foreign_dm, content: "<div>Just us two</div>")
    @deleted_message = Message.create!(user: @ana, channel: @public, content: "<div>Gone</div>", deleted_at: Time.current)
  end

  test "includes public channels, private channels the owner is in and their own DMs" do
    channel_ids = export[:channels].map { |channel| channel[:id] }

    assert_includes channel_ids, @public.id
    assert_includes channel_ids, @private_in.id
    assert_includes channel_ids, @own_dm.id
  end

  test "leaves out private channels and DMs the owner is not a member of, with their messages" do
    channel_ids = export[:channels].map { |channel| channel[:id] }
    message_ids = export[:messages].map { |message| message[:id] }

    assert_not_includes channel_ids, @private_out.id
    assert_not_includes channel_ids, @foreign_dm.id
    assert_not_includes message_ids, @private_out_message.id
    assert_not_includes message_ids, @foreign_dm_message.id
    json = export_json
    assert_not_includes json, "Secret plans"
    assert_not_includes json, "Just us two"
    assert_not_includes json, "export-private-out"
  end

  test "messages from readable channels are present and deleted ones are not" do
    message_ids = export[:messages].map { |message| message[:id] }

    assert_equal [ @public_message, @reply, @private_in_message, @own_dm_message ].map(&:id).sort, message_ids.sort
    assert_not_includes message_ids, @deleted_message.id
  end

  test "channels carry their bookmarks in bar order, with who added them" do
    @public.channel_bookmarks.create!(title: "Runbook", url: "https://example.com/runbook", created_by: @ana)
    @public.channel_bookmarks.create!(title: "Board", url: "https://example.com/board", created_by: @user)

    bookmarks = export[:channels].find { |channel| channel[:id] == @public.id }[:bookmarks]

    assert_equal [ [ "Runbook", "https://example.com/runbook", 0, @ana.id ], [ "Board", "https://example.com/board", 1, @user.id ] ],
      bookmarks.map { |b| b.values_at(:title, :url, :position, :created_by_id) }
    assert_equal [], export[:channels].find { |channel| channel[:id] == @private_in.id }[:bookmarks]
  end

  test "channels say whether only owners can post" do
    @public.update!(only_owners_can_post: true)

    flags = export[:channels].to_h { |channel| [ channel[:id], channel[:only_owners_can_post] ] }

    assert_equal true, flags[@public.id]
    assert_equal false, flags[@private_in.id]
  end

  test "channels say whether join and leave lines are shown" do
    @public.update!(join_leave_messages_enabled: false)

    flags = export[:channels].to_h { |channel| [ channel[:id], channel[:join_leave_messages_enabled] ] }

    assert_equal false, flags[@public.id]
    assert_equal true, flags[@private_in.id]
  end

  test "organization and members carry the listed fields" do
    @ana.update!(time_zone: "Asia/Tokyo", title: "Backend engineer", pronouns: "she/her",
                 notification_schedule_days: User::SCHEDULE_WEEKDAYS, notification_schedule_start_minute: 540,
                 notification_schedule_end_minute: 1080,
                 notification_schedule_hours: [ { day: 4, start_minute: 540, end_minute: 780 } ])
    organization = export[:organization]
    assert_equal "Export Org", organization[:name]
    assert_equal @organization.slug, organization[:slug]
    assert_equal Parletto::VERSION, organization[:parletto_version]
    assert organization[:created_at]
    assert organization[:exported_at]

    ana = export[:members].find { |member| member[:id] == @ana.id }
    assert_equal({ id: @ana.id, name: "Ana", email: "export-ana@example.com", time_zone: "Asia/Tokyo",
                   title: "Backend engineer", pronouns: "she/her", role: "member",
                   joined_at: @organization.organization_memberships.find_by!(user: @ana).created_at,
                   notification_schedule_days: User::SCHEDULE_WEEKDAYS, notification_schedule_start_minute: 540,
                   notification_schedule_end_minute: 1080,
                   notification_schedule_hours: [ { "day" => 4, "start_minute" => 540, "end_minute" => 780 } ], two_factor_enabled: false }, ana)
    assert_equal "owner", export[:members].find { |member| member[:id] == @user.id }[:role]
  end

  test "members say whether two-factor sign-in is on, never its secrets" do
    @ana.start_two_factor_setup!
    codes = @ana.enable_two_factor!(ROTP::TOTP.new(@ana.reload.otp_secret).now)

    members = export[:members].index_by { |member| member[:id] }
    assert_equal true, members[@ana.id][:two_factor_enabled]
    assert_equal false, members[@user.id][:two_factor_enabled]

    json = export_json
    assert_not_includes json, @ana.otp_secret
    codes.each { |code| assert_not_includes json, code }
    @ana.otp_recovery_code_digests.each { |digest| assert_not_includes json, digest }
  end

  test "user groups are listed with their members' ids" do
    group = UserGroup.create!(organization: @organization, handle: "designers", name: "Design team")
    group.member_ids = [ @ana.id, @user.id ]

    assert_equal [ { handle: "designers", name: "Design team", member_ids: [ @ana.id, @user.id ].sort } ], export[:user_groups]
  end

  test "the exporting owner's own sidebar sections are listed with their channels, nobody else's" do
    work = SidebarSection.create!(user: @user, organization: @organization, name: "Work")
    later = SidebarSection.create!(user: @user, organization: @organization, name: "Later", collapsed: true)
    ana_section = SidebarSection.create!(user: @ana, organization: @organization, name: "Ana's own")
    @user.channel_memberships.find_by!(channel: @private_in).update!(sidebar_section: work)
    @user.channel_memberships.find_by!(channel: @own_dm).update!(sidebar_section: work)
    @ana.channel_memberships.find_by!(channel: @private_out).update!(sidebar_section: ana_section)

    assert_equal [
      { id: work.id, name: "Work", position: 0, collapsed: false, channel_ids: [ @private_in.id, @own_dm.id ].sort },
      { id: later.id, name: "Later", position: 1, collapsed: true, channel_ids: [] }
    ], export[:sidebar_sections]
    assert_not_includes export_json, "Ana's own"
  end

  test "channels say whether they are private and list members only for private ones" do
    public_channel = export[:channels].find { |channel| channel[:id] == @public.id }
    private_channel = export[:channels].find { |channel| channel[:id] == @private_in.id }
    dm = export[:channels].find { |channel| channel[:id] == @own_dm.id }

    assert_equal "export-public", public_channel[:name]
    assert_equal "Everything public", public_channel[:description]
    assert public_channel.key?(:description)
    assert_nil private_channel[:description]
    assert_equal false, public_channel[:private]
    assert_not public_channel.key?(:member_ids)
    assert public_channel[:created_at]

    assert_equal true, private_channel[:private]
    assert_equal [ @user.id, @ana.id ].sort, private_channel[:member_ids]

    assert_equal false, public_channel[:default_for_new_members]

    assert_equal "dm", dm[:kind]
    assert_equal true, dm[:private]
    assert_equal [ @user.id, @ana.id ].sort, dm[:member_ids]
  end

  test "the organization carries its message retention, nil for forever" do
    assert_nil export[:organization][:message_retention_days]

    @organization.update!(message_retention_days: 90)
    assert_equal 90, exporter.as_json[:organization][:message_retention_days]
  end

  test "the organization carries its welcome message, nil when off" do
    assert_nil export[:organization][:welcome_message]

    @organization.update!(welcome_message: "Say hi in #general")
    assert_equal "Say hi in #general", exporter.as_json[:organization][:welcome_message]
  end

  test "the organization says whether it requires two-factor sign-in" do
    assert_equal false, export[:organization][:require_two_factor]

    @organization.update!(require_two_factor: true)
    assert_equal true, exporter.as_json[:organization][:require_two_factor]
  end

  test "channels say whether new members join them" do
    @public.update!(default_for_new_members: true)

    public_channel = export[:channels].find { |channel| channel[:id] == @public.id }
    assert_equal true, public_channel[:default_for_new_members]
  end

  test "messages carry text, thread parent, reactions as emoji to user ids, and pins" do
    Reaction.create!(message: @public_message, user: @ana, emoji: "👍")
    Reaction.create!(message: @public_message, user: @user, emoji: "👍")
    Reaction.create!(message: @public_message, user: @ben, emoji: "🎉")
    Pin.create!(message: @public_message, channel: @public, pinned_by: @user)

    message = export[:messages].find { |m| m[:id] == @public_message.id }
    assert_equal @public.id, message[:channel_id]
    assert_equal @ana.id, message[:user_id]
    assert_equal "Hello public", message[:plain_text]
    assert_nil message[:thread_parent_id]
    assert message[:created_at]
    assert message.key?(:edited_at)
    assert_equal({ "👍" => [ @ana.id, @user.id ], "🎉" => [ @ben.id ] }, message[:reactions])
    assert_equal @user.id, message[:pin][:pinned_by_id]
    assert_equal [], message[:attachments]

    reply = export[:messages].find { |m| m[:id] == @reply.id }
    assert_equal @public_message.id, reply[:thread_parent_id]
    assert_equal({}, reply[:reactions])
    assert_nil reply[:pin]
  end

  test "attachments are listed with an absolute download url, not their bytes" do
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("png bytes"), filename: "photo.png",
      content_type: "image/png", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.png")
    message = Message.create!(user: @user, channel: @private_in,
      content: %(<div>photo</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))

    attachments = export[:messages].find { |m| m[:id] == message.id }[:attachments]

    assert_equal 1, attachments.size
    attachment = attachments.first
    assert_equal "photo.png", attachment[:filename]
    assert_equal "image/png", attachment[:content_type]
    assert_equal 9, attachment[:byte_size]
    assert_match %r{\Ahttps?://}, attachment[:download_url]
    assert_includes attachment[:download_url], blob.key
    assert_not_includes export_json, "png bytes"
  end

  test "a channel's documents carry their title, version, last editor and history, mentions as text and files as download urls" do
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("pdf bytes"), filename: "plan.pdf",
      content_type: "application/pdf", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}.pdf")
    mention = %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">@Ana</span>","contentType":"text/x-mention"}'></figure>)
    goals = ChannelDocument.create_for!(channel: @public, user: @ana, title: "Goals", body: "<div><b>Goals</b></div>")
    goals.save_edit!(user: @user, base_version: 1,
      body: %(<div><b>Goals</b> for #{mention}</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
    ChannelDocument.create_for!(channel: @public, user: @user, title: "Notes", body: "<div>Notes</div>")
    ChannelDocument.create_for!(channel: @private_out, user: @ana, title: "Secret", body: "<div>Secret canvas</div>")

    channels = export[:channels].index_by { |channel| channel[:id] }
    documents = channels[@public.id][:documents]

    assert_equal [ "Goals", "Notes" ], documents.map { |d| d[:title] }
    document = documents.first
    assert_equal [ 2, @user.id, @ana.id ], document.values_at(:version, :last_edited_by_id, :created_by_id)
    assert_equal "<div><b>Goals</b> for @Ana</div>", document[:body_html].strip
    assert_equal [ [ "plan.pdf", "application/pdf", 9 ] ], document[:attachments].map { |a| a.values_at(:filename, :content_type, :byte_size) }
    assert_includes document[:attachments].first[:download_url], blob.key
    assert_equal [ [ 1, @ana.id, [] ], [ 2, @user.id, [ "plan.pdf" ] ] ],
      document[:revisions].map { |r| [ r[:version], r[:editor_id], r[:attachments].map { |a| a[:filename] } ] }
    assert_includes document[:revisions].first[:body_html], "Goals"
    assert_equal [], channels[@private_in.id][:documents]
    assert_not_includes export_json, "Secret canvas"
    assert_not_includes export_json, "sgid"
  end

  test "a document's comment threads come with their quote, anchor, resolution and comments, and its text without the marks (PCORE-861)" do
    document = ChannelDocument.create_for!(channel: @public, user: @ana, title: "Goals", body: "<div>Ship the plan on Friday</div>")
    open = document.comment_threads.create!(author: @ana, quoted_text: "plan", start_offset: 9, end_offset: 13)
    open.comments.create!(author: @ana, body: "Which plan?")
    open.comments.create!(author: @user, body: "The launch one")
    resolved = document.comment_threads.create!(author: @user, quoted_text: "Friday", start_offset: 17, end_offset: 23,
      resolved_at: 1.hour.ago, resolved_by: @ana)
    resolved.comments.create!(author: @user, body: "Or Monday?")
    document.wrap_comment_marks!([ [ open.id, "plan", 9 ], [ resolved.id, "Friday", 17 ] ])
    assert_includes document.stored_body_html, "<mark"

    exported = export[:channels].find { |channel| channel[:id] == @public.id }[:documents].sole

    assert_equal "<div>Ship the plan on Friday</div>", exported[:body_html].strip
    assert_not_includes export_json, "data-comment-id"
    threads = exported[:comments]
    assert_equal [ [ "plan", 9, 13, @ana.id, nil, nil ], [ "Friday", 17, 23, @user.id, @ana.id, resolved.resolved_at.to_i ] ],
      threads.map { |t| [ *t.values_at(:quoted_text, :start_offset, :end_offset, :author_id, :resolved_by_id), t[:resolved_at]&.to_i ] }
    assert_equal [ [ @ana.id, "Which plan?" ], [ @user.id, "The launch one" ] ], threads.first[:comments].map { |c| c.values_at(:author_id, :body) }
    assert threads.first[:comments].all? { |c| c[:created_at] }
    assert_equal open.created_at.to_i, threads.first[:created_at].to_i
  end

  # Saved messages are private to each user
  test "leaves out saved messages" do
    SavedMessage.create!(user: @user, message: @public_message)

    assert_not_includes export_json, "saved"
  end

  test "custom emoji carry their name, creator and the image itself" do
    shipit = CustomEmoji.create!(organization: @organization, name: "shipit", created_by: @ana)
    shipit.store_image!(Rack::Test::UploadedFile.new(file_fixture("avatar.png"), "image/png"))
    CustomEmoji.create!(organization: @organization, name: "noimage", created_by: @user)
    CustomEmoji.create!(organization: create_organization("Other Org"), name: "elsewhere", created_by: @ana)

    noimage, exported = export[:custom_emojis]
    assert_equal [ "noimage", "shipit" ], export[:custom_emojis].map { |emoji| emoji[:name] }
    assert_nil noimage[:image]
    assert_equal @ana.id, exported[:created_by_id]
    assert_equal "image/png", exported[:image][:content_type]
    assert_equal "avatar.png", exported[:image][:filename]
    assert_equal file_fixture("avatar.png").binread, Base64.strict_decode64(exported[:image][:data])
  end

  test "filename has the slug and today's date" do
    travel_to Time.zone.local(2026, 10, 28, 12) do
      assert_equal "parletto-#{@organization.slug}-2026-10-28.json", exporter.filename
    end
  end

  private

  def exporter
    OrganizationExport.new(organization: @organization, user: @user, base_url: "https://chat.example.com")
  end

  def export
    @export ||= exporter.as_json
  end

  def export_json
    exporter.to_json
  end

  def private_channel(name, *members)
    channel = Channel.create!(name: name, kind: :private_channel, organization: @organization, created_by: members.first)
    members.each { |member| ChannelMembership.create!(user: member, channel: channel) }
    channel
  end
end
