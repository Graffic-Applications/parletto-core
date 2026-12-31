require "test_helper"

# Exports organization one with OrganizationExport and imports the
# file into organization two in the same database. Ana's email is changed in
# the file, so she stands for someone who has no account on the new server,
# while Test User One (test1@example.com) is matched by email.
class OrganizationImportTest < ActionDispatch::IntegrationTest
  setup do
    @source = organizations(:one)
    @target = organizations(:two)
    @owner = users(:one) # owner of organization one, not in organization two
    messages(:one).destroy # the fixture has no content, so it would be skipped and counted
    @ana = User.create!(name: "Ana Source", email: "ana.source@example.com", password: "parletto-demo-42",
                       password_confirmation: "parletto-demo-42")
    @source.organization_memberships.create!(user: @ana, role: "member")

    @general = @source.channels.create!(name: "General", kind: :public_channel, description: "Everything")
    @planning = @source.channels.create!(name: "Release planning", kind: :private_channel)
    [ @owner, @ana ].each { |user| user.ensure_membership_in(@general) }
    [ @owner, @ana ].each { |user| user.ensure_membership_in(@planning) }
    @dm = Channel.find_or_create_dm([ @owner.id, @ana.id ], @source)

    @root = post_message(@general, @owner, "Plan is ready\nsee <the doc> & comment", at: 3.days.ago)
    @reply = post_message(@general, @ana, "Looks good", at: 2.days.ago, root: @root)
    @root.reactions.create!(user: @ana, emoji: "👍")
    Pin.create!(message: @root, channel: @general, pinned_by: @ana)
    post_message(@planning, @ana, "Ship it Friday?", at: 1.day.ago)
    post_message(@dm, @owner, "Just between us", at: 1.hour.ago)
    shipit = @source.custom_emojis.create!(name: "shipit", created_by: @ana)
    shipit.store_image!(Rack::Test::UploadedFile.new(file_fixture("avatar.png"), "image/png"))
    @shipping = post_message(@general, @owner, "Shipping :shipit:", at: 1.day.ago)
    @shipping.reactions.create!(user: @ana, emoji: ":shipit:")
    @general.channel_bookmarks.create!(title: "Runbook", url: "https://example.com/runbook", created_by: @ana)
    @general.channel_bookmarks.create!(title: "Board", url: "https://example.com/board", created_by: @owner)

    @dir = Dir.mktmpdir
    @path = File.join(@dir, "parletto-test-organization-one.json")
    write_export { |export| export }
  end

  teardown do
    FileUtils.remove_entry(@dir) if @dir
  end

  def post_message(channel, user, text, at:, root: nil)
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

  test "a join line exports with its kind and comes back as one (PCORE-528)" do
    line = JoinMessages.post(user: @ana, channels: [ @general ]).sole
    write_export do |export|
      assert_equal "system_join", export["messages"].find { |m| m["id"] == line.id }["kind"]
      assert_equal %w[message], export["messages"].reject { |m| m["id"] == line.id }.map { |m| m["kind"] }.uniq
      export
    end

    import

    imported = target_channel("General").messages.find_by!(plain_text: "Ana Source joined #General")
    assert imported.system?
    assert_equal 0, target_channel("General").messages.where.not(id: imported.id).where(kind: "system_join").count
  end

  test "channels, members, roles, messages, a thread, a reaction and a pin come across" do
    result = nil
    # Ana, and the "Parletto import" placeholder that records the audit event
    assert_difference -> { User.count } => 2, -> { Message.count } => 5, -> { Reaction.count } => 2, -> { Pin.count } => 1 do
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

  test "a guest is exported as a guest and imported as one, joining only the channels they were in" do
    @ana.organization_membership_for(@source).update!(role: "guest")
    write_export do |export|
      assert_equal "guest", export["members"].find { |m| m["email"] == "ana@self-hosted.example" }["role"]
      export
    end
    @target.channels.create!(name: "Lobby", kind: :public_channel, default_for_new_members: true)

    import

    assert_equal "guest", new_ana.organization_membership_for(@target).role
    assert_not new_ana.channel_memberships.exists?(channel: target_channel("Lobby"))
    assert new_ana.channel_memberships.exists?(channel: target_channel("Release planning"))
  end

  test "a created account gets the exported title and pronouns; an existing one keeps its own" do
    @ana.update!(title: "Backend engineer", pronouns: "she/her")
    @owner.update!(title: "Founder")
    write_export do |export|
      export["members"].find { |m| m["email"] == @owner.email }["title"] = "Changed in the file"
      export
    end

    import

    assert_equal "Backend engineer", new_ana.title
    assert_equal "she/her", new_ana.pronouns
    assert_equal "Founder", @owner.reload.title
  end

  test "a created account gets the exported time zone and notification schedule; an existing one keeps its own" do
    @ana.update!(time_zone: "Europe/Berlin", notification_schedule_days: User::SCHEDULE_WEEKDAYS,
                 notification_schedule_start_minute: 22 * 60, notification_schedule_end_minute: 8 * 60,
                 notification_schedule_hours: [ { day: 4, start_minute: 23 * 60, end_minute: 10 * 60 } ])
    @owner.update!(time_zone: "Asia/Tokyo")
    write_export do |export|
      owner = export["members"].find { |m| m["email"] == @owner.email }
      owner["time_zone"] = "Europe/Paris"
      owner["notification_schedule_days"] = 1
      export
    end

    import

    assert_equal [ "Europe/Berlin", User::SCHEDULE_WEEKDAYS, 22 * 60, 8 * 60, [ { "day" => 4, "start_minute" => 1380, "end_minute" => 600 } ] ],
      new_ana.slice(:time_zone, :notification_schedule_days, :notification_schedule_start_minute, :notification_schedule_end_minute, :notification_schedule_hours).values
    assert_equal [ "Asia/Tokyo", User::SCHEDULE_EVERY_DAY ], @owner.reload.slice(:time_zone, :notification_schedule_days).values
  end

  test "an exported schedule that isn't valid leaves the created account's defaults" do
    write_export do |export|
      ana = export["members"].find { |m| m["email"] == "ana@self-hosted.example" }
      ana["notification_schedule_days"] = 0
      export
    end

    import

    assert new_ana.notification_schedule_always?
  end

  test "an exported title or pronouns that are too long are cut, and blanks stay nil" do
    write_export do |export|
      ana = export["members"].find { |m| m["email"] == "ana@self-hosted.example" }
      ana["title"] = "x" * 100
      ana["pronouns"] = "   "
      export
    end

    import

    assert_equal "x" * User::TITLE_MAX, new_ana.title
    assert_nil new_ana.pronouns
  end

  test "private channels and DMs keep their members, mapped to the new accounts" do
    import

    assert_equal [ @owner, new_ana ].sort_by(&:id), target_channel("Release planning").users.sort_by(&:id)
    dm = @target.channels.direct_messages.with_exact_members([ @owner.id, new_ana.id ]).first
    assert dm
    assert_equal [ "Just between us" ], dm.messages.pluck(:plain_text)
  end

  test "a created public channel keeps its default flag; a reused one and a private one don't take it" do
    design = @source.channels.create!(name: "Design", default_for_new_members: true)
    @source.channels.create!(name: "Ops", default_for_new_members: true)
    @owner.ensure_membership_in(design)
    ops = @target.channels.create!(name: "ops")
    write_export do |export|
      export["channels"].find { |c| c["name"] == "Release planning" }["default_for_new_members"] = true
      export
    end

    import

    assert target_channel("Design").default_for_new_members
    assert_not ops.reload.default_for_new_members
    assert_not target_channel("Release planning").default_for_new_members
  end

  test "the message retention comes across when the organization has none, and never shortens its own" do
    @source.update!(message_retention_days: 90)
    write_export { |export| export }

    result = import
    assert_equal 90, @target.reload.message_retention_days
    assert_includes result.summary, "Message retention set to 90 days from the export"

    @source.update!(message_retention_days: 30)
    write_export { |export| export }
    result = import
    assert_equal 90, @target.reload.message_retention_days
    assert_not_includes result.summary, "Message retention"
  end

  test "an export without a retention, or with an unknown one, keeps messages forever" do
    import
    assert_nil @target.reload.message_retention_days

    write_export { |export| export["organization"]["message_retention_days"] = 7; export }
    import
    assert_nil @target.reload.message_retention_days
  end

  test "the welcome message comes across only when the organization has none" do
    @source.update!(welcome_message: "Hello from the old server")
    write_export { |export| export }

    result = import
    assert_equal "Hello from the old server", @target.reload.welcome_message
    assert_includes result.summary, "Welcome message taken from the export"

    @source.update!(welcome_message: "Another one")
    write_export { |export| export }
    result = import
    assert_equal "Hello from the old server", @target.reload.welcome_message
    assert_not_includes result.summary, "Welcome message"
  end

  test "an export without a welcome message, or with one that is too long, leaves it off" do
    import
    assert_nil @target.reload.welcome_message

    write_export { |export| export["organization"]["welcome_message"] = "a" * 2001; export }
    import
    assert_nil @target.reload.welcome_message
  end

  test "a DM with yourself comes back as the importer's self-DM, and a one-member leftover DM doesn't (PCORE-730)" do
    notes = Channel.find_or_create_self_dm(@owner.id, @source)
    post_message(notes, @owner, "Buy milk", at: 1.hour.ago)
    # Ana left: her DM with the owner keeps only the owner
    @dm.channel_memberships.where(user: @ana).destroy_all
    write_export { |export| export }

    import
    imported = @target.channels.find_by!(self_dm_user_id: @owner.id)
    assert_equal [ "Buy milk" ], imported.messages.pluck(:plain_text)
    assert_equal [ @owner.id ], imported.channel_memberships.pluck(:user_id)
    leftover = @target.channels.direct_messages.where(self_dm_user_id: nil).with_exact_members([ @owner.id ]).sole
    assert_equal [ "Just between us" ], leftover.messages.pluck(:plain_text)

    assert_no_difference -> { Channel.count } do
      import
    end
  end

  test "a second run adds nothing" do
    import

    result = nil
    counts = [ User, Channel, Message, Reaction, Pin, ChannelMembership, OrganizationMembership, ThreadParticipation,
               CustomEmoji, ActiveStorage::Blob, ChannelBookmark ]
    assert_no_difference counts.map { |model| -> { model.count } } do
      result = import
    end

    assert_empty result.created_users
    assert_equal 0, result.channels_created
    assert_equal 0, result.messages
    assert_equal 5, result.already_imported
    assert_equal 0, result.emojis_created
    assert_equal 1, result.emojis_existing
  end

  test "channel bookmarks come across in order, by their new accounts" do
    result = import

    bookmarks = target_channel("General").channel_bookmarks.ordered
    assert_equal [ [ "Runbook", "https://example.com/runbook" ], [ "Board", "https://example.com/board" ] ],
      bookmarks.map { |b| [ b.title, b.url ] }
    assert_equal new_ana, bookmarks.first.created_by
    assert_equal 2, result.bookmarks
    assert_includes result.summary, "Bookmarks: 2"
  end

  def write_canvas
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("pdf bytes"), filename: "plan.pdf",
      content_type: "application/pdf", key: "organizations/#{@source.id}/files/#{SecureRandom.alphanumeric(28)}.pdf")
    document = travel_to 2.days.ago do
      ChannelDocument.create_for!(channel: @general, user: @ana, title: "Goals",
        body: "<div><b>Goals</b></div><ul><li>Ship</li></ul>")
    end
    travel_to 1.day.ago do
      document.save_edit!(user: @owner, base_version: 1,
        body: %(<div><b>Goals</b> and the plan</div><action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment>))
    end
    write_export { |export| export }
  end

  test "a channel's documents come across with their history, by the new accounts, without their files" do
    write_canvas
    ChannelDocument.create_for!(channel: @general, user: @owner, title: "Second", body: "<div>Two</div>")
    write_export { |export| export }
    source = @general.canvas

    result = import

    assert_equal [ "Goals", "Second" ], target_channel("General").documents.map(&:title)
    canvas = target_channel("General").canvas
    assert_equal [ 2, @owner, new_ana ], [ canvas.lock_version, canvas.last_edited_by, canvas.created_by ]
    assert_equal @target, canvas.organization
    assert_in_delta source.updated_at, canvas.updated_at, 1.second
    assert_equal "Goals and the plan", canvas.body.to_plain_text.strip
    assert_includes canvas.body.to_s, "<b>Goals</b>"
    assert_empty canvas.body.embeds
    assert_not_includes canvas.body.body.to_html, "action-text-attachment"

    revisions = canvas.revisions.order(:version)
    assert_equal [ [ 1, new_ana ], [ 2, @owner ] ], revisions.map { |r| [ r.version, r.editor ] }
    assert_includes revisions.first.body.to_s, "<li>Ship</li>"
    assert_not_includes revisions.last.body.body.to_html, "action-text-attachment"
    assert_equal source.revisions.order(:version).map { |r| r.created_at.to_i }, revisions.map { |r| r.created_at.to_i }

    assert_equal [ 2, 3 ], [ result.documents, result.document_revisions ]
    assert_equal 1, result.skipped["attachments (uploads are not in the export)"]
    assert_includes result.summary, "Documents: 2 (3 saved versions)"
    assert_equal 2, @target.audit_events.sole.metadata["documents_created"]

    # The imported document takes the next save from its own version
    canvas.save_edit!(user: new_ana, body: "<div>Next</div>", base_version: 2)
    assert_equal 3, canvas.reload.lock_version
  end

  test "an export from before documents brings the channel's canvas as a Canvas document" do
    write_canvas
    write_export do |export|
      general = export["channels"].find { |c| c["id"] == @general.id }
      document = general.delete("documents").sole
      general["canvas"] = document.except("title", "created_by_id", "created_at")
      export
    end

    result = import

    document = target_channel("General").documents.sole
    assert_equal [ "Canvas", 2, @owner, nil ], [ document.title, document.lock_version, document.last_edited_by, document.created_by ]
    assert_equal "Goals and the plan", document.body.to_plain_text.strip
    assert_equal [ 1, 2 ], [ result.documents, result.document_revisions ]
  end

  test "a canvas edited by someone not in the export keeps their versions without an editor, and a second run adds nothing" do
    write_canvas
    write_export do |export|
      general = export["channels"].find { |c| c["id"] == @general.id }
      general["documents"].first["last_edited_by_id"] = 0
      general["documents"].first["revisions"].each { |r| r["editor_id"] = nil }
      export
    end

    import
    canvas = target_channel("General").canvas
    assert_nil canvas.last_edited_by
    assert_equal [ nil, nil ], canvas.revisions.map(&:editor)

    result = nil
    assert_no_difference [ -> { ChannelDocument.count }, -> { ChannelDocumentRevision.count }, -> { ActionText::RichText.count } ] do
      result = import
    end
    assert_equal 0, result.documents
    assert_equal 1, result.skipped["documents of channels that already have some"]
  end

  test "a canvas too long to store is skipped without failing the channel" do
    write_canvas
    write_export do |export|
      export["channels"].find { |c| c["id"] == @general.id }["documents"].first["body_html"] = "<div>#{"a" * ChannelDocument::MAX_BODY_BYTES}</div>"
      export
    end

    result = import

    assert_nil target_channel("General").canvas
    assert_equal 1, result.skipped.select { |reason, _| reason.start_with?("documents Parletto can't store") }.values.sum
    assert_equal 2, target_channel("General").channel_bookmarks.count
  end

  def write_commented_document
    document = ChannelDocument.create_for!(channel: @general, user: @ana, title: "Goals", body: "<div>Ship the plan on Friday</div>")
    text = document.document_text
    @plan = text.locate(thread_id: 0, quoted_text: "plan", near_offset: 0)
    @friday = text.locate(thread_id: 0, quoted_text: "Friday", near_offset: 0)
    travel_to 2.hours.ago do
      @open_thread = document.comment_threads.create!(author: @ana, quoted_text: "plan", start_offset: @plan[0], end_offset: @plan[1])
      @open_thread.comments.create!(author: @ana, body: "Which plan?")
    end
    @open_thread.comments.create!(author: @owner, body: "The launch one")
    @resolved_thread = document.comment_threads.create!(author: @owner, quoted_text: "Friday", start_offset: @friday[0],
      end_offset: @friday[1], resolved_at: 1.hour.ago, resolved_by: @ana)
    @resolved_thread.comments.create!(author: @owner, body: "Or Monday?")
    document.wrap_comment_marks!([ [ @open_thread.id, "plan", @plan[0] ], [ @resolved_thread.id, "Friday", @friday[0] ] ])
    write_export { |export| yield(export, export["channels"].find { |c| c["id"] == @general.id }["documents"].sole) }
  end

  test "a document's comment threads come across anchored and marked again, by the new accounts, resolved ones resolved (PCORE-861)" do
    write_commented_document { |export, _| export }

    result = import

    document = target_channel("General").documents.sole
    threads = document.comment_threads.order(:created_at)
    assert_equal [ [ "plan", *@plan, new_ana, nil, nil ], [ "Friday", *@friday, @owner, new_ana, @resolved_thread.resolved_at.to_i ] ],
      threads.map { |t| [ t.quoted_text, t.start_offset, t.end_offset, t.author, t.resolved_by, t.resolved_at&.to_i ] }
    assert_equal @open_thread.created_at.to_i, threads.first.created_at.to_i
    assert_equal [ [ new_ana, "Which plan?" ], [ @owner, "The launch one" ] ], threads.first.comments.map { |c| [ c.author, c.body ] }
    assert_equal @open_thread.comments.map { |c| c.created_at.to_i }, threads.first.comments.map { |c| c.created_at.to_i }
    assert threads.second.resolved?

    # The marks hold the new threads' ids, and the text reads as it did
    text = document.document_text
    assert_equal({ threads.first.id => @plan, threads.second.id => @friday }, text.marks)
    assert_equal "Ship the plan on Friday", text.text.strip
    assert_equal [ 2, 3 ], [ result.document_comment_threads, result.document_comments ]
    assert_includes result.summary, "Document comments: 3 in 2 threads"

    # The open thread follows its text through the next edit
    document.save_edit!(user: new_ana, base_version: document.lock_version, body: "<div>Now ship the plan on Friday</div>")
    assert_equal [ @plan[0] + 4, @plan[1] + 4 ], threads.first.reload.values_at(:start_offset, :end_offset)
  end

  test "an export from before comments, with the marks in its text, imports the document without them (PCORE-861)" do
    write_commented_document do |export, exported|
      exported.delete("comments")
      exported["body_html"] = %(<div>Ship the <mark data-comment-id="#{@open_thread.id}">plan</mark> on Friday</div>)
      export
    end

    result = import

    document = target_channel("General").documents.sole
    assert_empty document.comment_threads
    assert_not_includes document.stored_body_html, "<mark"
    assert_equal "Ship the plan on Friday", document.body.to_plain_text.strip
    assert_equal [ 1, 0 ], [ result.documents, result.document_comment_threads ]
  end

  test "a comment thread whose quote is gone keeps its offsets, and one without a comment that can be stored is skipped (PCORE-861)" do
    write_commented_document do |export, exported|
      exported["comments"].first["quoted_text"] = "roadmap"
      exported["comments"].second["comments"].first["body"] = "   "
      export
    end

    result = import

    thread = target_channel("General").documents.sole.comment_threads.sole
    assert_equal [ "roadmap", *@plan ], [ thread.quoted_text, thread.start_offset, thread.end_offset ]
    assert_nil thread.locate(thread.channel_document.document_text)
    assert_equal 1, result.skipped["document comment threads without a comment Parletto can store"]
    assert_equal 1, result.skipped.select { |reason, _| reason.start_with?("document comments Parletto can't store") }.values.sum
  end

  test "an export from before canvases imports without one" do
    result = import

    assert_nil target_channel("General").canvas
    assert_equal 0, result.documents
  end

  test "an announcement channel stays owners-only" do
    @planning.update!(only_owners_can_post: true)
    write_export { |export| export }

    import

    assert target_channel("Release planning").only_owners_can_post?
    assert_not target_channel("General").only_owners_can_post?
  end

  test "a channel with join and leave lines hidden keeps them hidden" do
    @planning.update!(join_leave_messages_enabled: false)
    write_export { |export| export }

    import

    assert_not target_channel("Release planning").join_leave_messages_enabled?
  end

  test "an older export without the flag leaves join and leave lines on" do
    @planning.update!(join_leave_messages_enabled: false)
    write_export do |export|
      export["channels"].find { |channel| channel["name"] == "Release planning" }.delete("join_leave_messages_enabled")
      export
    end

    import

    assert target_channel("Release planning").join_leave_messages_enabled?
  end

  test "a bookmark with a javascript: URL in the file is skipped without failing the import" do
    write_export do |export|
      general = export["channels"].find { |c| c["name"] == "General" }
      general["bookmarks"] << { "title" => "Evil", "url" => "javascript:alert(1)", "position" => 9 }
      export
    end

    result = import

    assert_equal %w[Runbook Board], target_channel("General").channel_bookmarks.ordered.map(&:title)
    assert_equal 1, result.skipped.select { |reason, _| reason.start_with?("bookmarks") }.values.sum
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

  test "custom emoji come across with their image, so :shipit: in messages and reactions shows it" do
    result = import

    assert_equal 1, result.emojis_created
    assert_includes result.summary, "Custom emoji: 1 created, 0 already there"
    emoji = @target.custom_emojis.find_by!(name: "shipit")
    assert_equal new_ana, emoji.created_by
    assert_match %r{\Aorganizations/#{@target.id}/icons/emoji-}, emoji.image.blob.key
    assert_equal file_fixture("avatar.png").binread, emoji.image_data

    shipping = target_channel("General").messages.find_by!(import_ref: "parletto:#{@shipping.id}")
    assert_equal "Shipping :shipit:", shipping.plain_text
    assert_equal [ ":shipit:" ], shipping.reactions.map(&:emoji)

    # The client swaps :shipit: for the image of the emoji this lists
    log_in_as users(:two)
    get "/api/v1/custom_emojis", as: :json
    listed = response.parsed_body["custom_emojis"].find { |e| e["name"] == "shipit" }
    assert_match %r{/organizations/#{@target.id}/icons/emoji-}, listed["url"]
  end

  test "custom emoji aliases come across after the emoji they name" do
    lgtm = @source.custom_emojis.build(name: "lgtm", created_by: @ana)
    lgtm.alias_for = "👍"
    lgtm.save!
    ship = @source.custom_emojis.build(name: "aaa_ship", created_by: @ana)
    ship.alias_for = ":shipit:"
    ship.save!
    write_export do |export|
      export["custom_emojis"] << { "name" => "orphan", "image" => nil, "alias_for" => ":nothere:" }
      export
    end

    result = import

    assert_equal 3, result.emojis_created
    assert_equal 1, result.skipped["custom emoji alias of an emoji that isn't there"]
    assert_equal "👍", @target.custom_emojis.find_by!(name: "lgtm").alias_for
    assert_equal @target.custom_emojis.find_by!(name: "shipit"), @target.custom_emojis.find_by!(name: "aaa_ship").alias_target
  end

  test "an emoji whose name is taken is left alone, and one with a bad image is skipped without failing the import" do
    taken = @target.custom_emojis.create!(name: "shipit", created_by: users(:two))
    write_export do |export|
      export["custom_emojis"] << { "name" => "broken", "image" => { "content_type" => "image/png", "filename" => "x.png",
                                                                    "data" => Base64.strict_encode64("<html>no</html>") } }
      export["custom_emojis"] << { "name" => "garbled", "image" => { "content_type" => "image/png", "data" => "%%%" } }
      export["custom_emojis"] << { "name" => "missing", "image" => nil }
      export
    end

    result = nil
    assert_no_difference -> { CustomEmoji.count } do
      result = import
    end

    assert_empty result.channel_errors
    assert_equal 5, result.messages
    assert_equal 1, result.emojis_existing
    assert_equal 3, result.skipped["custom emoji without a PNG, GIF or WebP image of at most 256 KB"]
    assert_equal users(:two), taken.reload.created_by
    assert_not taken.image.attached?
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

  test "an import records one audit event by the Parletto import placeholder with counts of what it created" do
    assert_difference -> { @target.audit_events.count }, 1 do
      import
    end

    event = @target.audit_events.sole
    assert_equal "organization_imported", event.action
    # Not a rename or an icon change
    assert_not @target.audit_events.exists?(action: %w[organization_renamed organization_icon_changed])
    assert_equal OrganizationImport::PLACEHOLDER_NAME, event.actor.name
    assert_nil event.target
    assert_equal({ "format" => "json", "by" => "operator", "users_created" => 1, "channels_created" => 3,
                   "messages_created" => 5, "reactions_created" => 2, "pins_created" => 1, "bookmarks_created" => 2,
                   "documents_created" => 0, "custom_emojis_created" => 1 }, event.metadata)
    assert_not_includes event.metadata.to_json, @dir
    assert_not_includes event.metadata.to_json, "parletto-test-organization-one"

    # A second run is recorded too, with nothing created and the same placeholder
    assert_no_difference -> { User.count } do
      import
    end
    second = @target.audit_events.newest_first.first
    assert_equal event.actor, second.actor
    assert_equal 0, second.metadata["messages_created"]
  end

  test "a refused import records no audit event" do
    File.write(@path, JSON.generate({ "hello" => "world" }))

    assert_no_difference -> { AuditEvent.count } do
      assert_raises(OrganizationImport::Error) { import }
    end
  end
end
