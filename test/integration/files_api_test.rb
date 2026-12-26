require "test_helper"

# GET /api/v1/files lists the files shared in the channels and DMs the
# current user belongs to, in the current organization, newest first.
class FilesApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("files-api-me@example.com", "Filer Me")
    @other = create_user("files-api-other@example.com", "Filer Other")
    @third = create_user("files-api-third@example.com", "Filer Third")
    @organization = create_organization("Files Api Org")
    [ @other, @third ].each { |u| OrganizationMembership.create!(user: u, organization: @organization, role: "member") }
    @channel = create_channel("files-api-mine")
    [ @user, @other ].each { |u| ChannelMembership.create!(user: u, channel: @channel) }
    log_in_as @user
  end

  def blob(filename, content_type, organization: @organization)
    ActiveStorage::Blob.create_and_upload!(io: StringIO.new("data of #{filename}"), filename: filename,
      content_type: content_type, key: "organizations/#{organization.id}/files/#{SecureRandom.alphanumeric(28)}")
  end

  # A message by +user+ in +channel+ with the files embedded, as the composer posts them
  def share(channel, *blobs, user: @other, **attrs)
    figures = blobs.map { |b| %(<action-text-attachment sgid="#{b.attachable_sgid}"></action-text-attachment>) }.join
    Message.create!(user: user, channel: channel, content: "<div>here#{figures}</div>", **attrs)
  end

  def files(**params)
    get api_v1_files_path(params), as: :json
    assert_response :success
    response.parsed_body
  end

  def filenames(**params)
    files(**params)["files"].map { |f| f["filename"] }
  end

  test "requires login" do
    delete session_path
    get api_v1_files_path, as: :json
    assert_not_equal 200, response.status
  end

  test "the Files page renders the app for a member" do
    get organization_files_path(@organization)
    assert_response :success
  end

  test "returns each file's name, type, size, url, sharer, channel, message and time, newest first" do
    photo = blob("photo.png", "image/png")
    root = share(@channel, photo)
    plan = blob("plan.pdf", "application/pdf")
    reply = share(@channel, plan, thread_root: root)

    list = files["files"]

    assert_equal [ "plan.pdf", "photo.png" ], list.map { |f| f["filename"] }
    first = list.first
    assert_equal "application/pdf", first["content_type"]
    assert_equal plan.byte_size, first["byte_size"]
    assert_equal PresignedUrlService.url_for_blob(plan), first["url"]
    # Same-origin, so the native shells' browser tab can follow it too
    assert_equal "/uploads/#{plan.key}", first["download_url"]
    assert_equal reply.id, first["message_id"]
    assert_equal root.id, first["thread_root_id"]
    assert_equal reply.created_at.iso8601, first["shared_at"]
    assert_equal({ "id" => @channel.id, "name" => "files-api-mine", "kind" => "public_channel" }, first["channel"])
    assert_equal({ "id" => @other.id, "name" => "Filer Other" }, first["user"])
    assert_nil list.second["thread_root_id"]
  end

  test "lists every file of a message with several" do
    share(@channel, blob("a.png", "image/png"), blob("b.txt", "text/plain"))

    assert_equal [ "b.txt", "a.png" ], filenames
  end

  test "a private channel the user isn't in shares nothing" do
    closed = Channel.create!(name: "files-api-closed", organization: @organization, kind: :private_channel, created_by: @other)
    ChannelMembership.create!(user: @other, channel: closed)
    share(closed, blob("closed.pdf", "application/pdf"))

    assert_empty filenames
    # Not even by naming it
    assert_empty filenames(channel_id: closed.id)
  end

  test "a public channel the user hasn't joined shares nothing, as in search" do
    open = Channel.create!(name: "files-api-open", organization: @organization, created_by: @other)
    ChannelMembership.create!(user: @other, channel: open)
    share(open, blob("open.pdf", "application/pdf"))

    assert_empty filenames
  end

  test "DMs only for their participants" do
    theirs = Channel.find_or_create_dm([ @other.id, @third.id ], @organization)
    share(theirs, blob("gossip.png", "image/png"))
    mine = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    share(mine, blob("question.png", "image/png"))

    list = files["files"]
    assert_equal [ "question.png" ], list.map { |f| f["filename"] }
    assert_equal({ "id" => mine.id, "name" => "Filer Other", "kind" => "direct_message" }, list.first["channel"])

    log_in_as @third
    assert_equal [ "gossip.png" ], filenames
  end

  test "hides another organization's files" do
    elsewhere_org = Organization.create!(name: "Files Api Elsewhere")
    @created_objects << elsewhere_org
    OrganizationMembership.create!(user: @user, organization: elsewhere_org, role: "member")
    elsewhere = Channel.create!(name: "files-api-elsewhere", organization: elsewhere_org, created_by: @user)
    ChannelMembership.create!(user: @user, channel: elsewhere)
    share(elsewhere, blob("elsewhere.png", "image/png", organization: elsewhere_org), user: @user)
    share(@channel, blob("here.png", "image/png"))

    assert_equal [ "here.png" ], filenames
    assert_empty filenames(channel_id: elsewhere.id)
  end

  test "hides files of deleted messages, deleted channels and channels the user left; keeps archived ones" do
    gone = share(@channel, blob("deleted.png", "image/png"))
    gone.update_columns(deleted_at: Time.current)
    left = create_channel("files-api-left")
    share(left, blob("left.png", "image/png"))
    archived = create_channel("files-api-archived")
    ChannelMembership.create!(user: @user, channel: archived)
    share(archived, blob("archived.png", "image/png"))
    archived.update_columns(archived_at: Time.current)
    removed = create_channel("files-api-removed")
    ChannelMembership.create!(user: @user, channel: removed)
    share(removed, blob("removed.png", "image/png"))
    removed.update_columns(deleted_at: Time.current)

    assert_equal [ "archived.png" ], filenames
  end

  test "a file removed from a message by an edit is no longer listed" do
    message = share(@channel, blob("draft.png", "image/png"))
    message.update!(content: "<div>never mind</div>")

    assert_empty filenames
  end

  test "pending uploads, user photos and other attachments aren't files" do
    blob("pending.png", "image/png")
    @other.photo.attach(io: StringIO.new("face"), filename: "face.png", content_type: "image/png")

    assert_empty filenames
  end

  test "filters by channel" do
    other_channel = create_channel("files-api-other")
    ChannelMembership.create!(user: @user, channel: other_channel)
    share(@channel, blob("here.png", "image/png"))
    share(other_channel, blob("there.png", "image/png"))

    assert_equal [ "here.png" ], filenames(channel_id: @channel.id)
    assert_equal [ "there.png" ], filenames(channel_id: other_channel.id)
  end

  test "filters by the person who shared, leaving out app messages" do
    ChannelMembership.create!(user: @third, channel: @channel)
    share(@channel, blob("by-other.png", "image/png"))
    share(@channel, blob("by-third.png", "image/png"), user: @third)
    share(@channel, blob("by-app.png", "image/png"), app_name: "Deploy bot")

    assert_equal [ "by-third.png" ], filenames(user_id: @third.id)
    assert_equal [ "by-other.png" ], filenames(user_id: @other.id)
  end

  test "filters by type" do
    share(@channel, blob("photo.jpg", "image/jpeg"), blob("clip.mp4", "video/mp4"), blob("voice.webm", "audio/webm"),
      blob("plan.pdf", "application/pdf"), blob("notes.txt", "text/plain"))

    assert_equal [ "photo.jpg" ], filenames(type: "images")
    assert_equal [ "clip.mp4" ], filenames(type: "video")
    assert_equal [ "voice.webm" ], filenames(type: "audio")
    assert_equal [ "notes.txt", "plan.pdf" ], filenames(type: "documents")
  end

  test "rejects an unknown type or a malformed id" do
    get api_v1_files_path(type: "spreadsheets"), as: :json
    assert_response :bad_request
    get api_v1_files_path(before: "abc"), as: :json
    assert_response :bad_request
    get api_v1_files_path(channel_id: "1 OR 1=1"), as: :json
    assert_response :bad_request
  end

  test "pages with a cursor" do
    size = Api::V1::FilesController::PAGE_SIZE
    (size + 1).times { |i| share(@channel, blob("file-#{i}.txt", "text/plain")) }

    first = files
    assert_equal size, first["files"].size
    assert_equal "file-#{size}.txt", first["files"].first["filename"]
    assert first["has_more"]
    second = files(before: first["next_before"])
    assert_equal [ "file-0.txt" ], second["files"].map { |f| f["filename"] }
    assert_not second["has_more"]
    assert_nil second["next_before"]
  end

  test "a page is a fixed number of queries, whatever its channels, DMs and people" do
    # A DM's name needs its members: one preload, whatever the number of DMs
    share(@channel, blob("one.png", "image/png"))
    share(Channel.find_or_create_dm([ @user.id, @other.id ], @organization), blob("dm.png", "image/png"))
    files
    few = count_queries { files }

    ChannelMembership.create!(user: @third, channel: @channel)
    share(@channel, blob("two.png", "image/png"), user: @third)
    third_dm = Channel.find_or_create_dm([ @user.id, @third.id ], @organization)
    share(third_dm, blob("dm-3.png", "image/png"), blob("dm-3.pdf", "application/pdf"), user: @third)
    group_dm = Channel.find_or_create_dm([ @user.id, @other.id, @third.id ], @organization)
    share(group_dm, blob("group.png", "image/png"), user: @third)
    another = create_channel("files-api-another")
    ChannelMembership.create!(user: @user, channel: another)
    share(another, blob("three.png", "image/png"))

    assert_equal few, count_queries { assert_equal 7, files["files"].size }
  end

  # The page walks the embeds index newest first and joins the rest by primary
  # key, so it never sorts every message (or attachment) in the user's channels
  test "the page query walks the attachments index without sorting" do
    skip "SQLite query plan" unless ActiveRecord::Base.connection.adapter_name == "SQLite"

    sql = Message::SharedFiles.call(user: @user, organization: @organization, type: "documents", limit: 51).to_sql
    plan = ActiveRecord::Base.connection.select_rows("EXPLAIN QUERY PLAN #{sql}").map(&:last)

    assert_equal "SEARCH active_storage_attachments USING INDEX index_active_storage_attachments_on_record_type_name_id " \
      "(record_type=? AND name=?)", plan.first, plan.join("\n")
    assert plan.none? { |step| step.include?("TEMP B-TREE") }, plan.join("\n")
    %w[action_text_rich_texts messages active_storage_blobs].each do |table|
      assert plan.any? { |step| step.match?(/SEARCH #{table} USING INTEGER PRIMARY KEY/) }, plan.join("\n")
    end
  end

  # Counts query-cache hits too, as dashboard_test does
  def count_queries
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] unless payload[:name].in?([ "SCHEMA", "TRANSACTION" ]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    queries.size
  end
end
