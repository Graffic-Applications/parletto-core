require "test_helper"

# The legacy canvas API, now the channel's first document. GET/PUT
# /api/v1/channels/:id/canvas and GET /api/v1/channels/:id/canvas/revisions(/:revision_id):
# readable by anyone who can see the channel, saved by its members against the
# version the edit started from. Archived channels are read-only.
class ChannelCanvasApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("canvas-api-me@example.com", "Canvas Me")
    @other = create_user("canvas-api-other@example.com", "Canvas Other")
    @outsider = create_user("canvas-api-outsider@example.com", "Canvas Outsider")
    @organization = create_organization("Canvas Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
    @channel = create_channel("canvas-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def path(channel = @channel)
    "/api/v1/channels/#{channel.id}/canvas"
  end

  def save(body, version:, channel: @channel)
    put path(channel), params: { body: body, version: version }, as: :json
  end

  def capture_broadcasts(&block)
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }, &block)
    broadcasts
  end

  test "a channel without a canvas reads as an empty one at version 0" do
    get path, as: :json

    assert_response :success
    assert_equal({ "channel_id" => @channel.id, "version" => 0, "body" => "", "last_edited_by" => nil, "updated_at" => nil },
      response.parsed_body["canvas"])
  end

  test "a member saves the canvas, writing a revision, and the channel hears the new version without the body" do
    broadcasts = capture_broadcasts { save("<div>Runbook: <strong>restart</strong></div>", version: 0) }

    assert_response :success
    canvas = @channel.reload.canvas
    assert_equal [ 1, @user, @organization ], [ canvas.lock_version, canvas.last_edited_by, canvas.organization ]
    body = response.parsed_body["canvas"]
    assert_equal 1, body["version"]
    assert_includes body["body"], "<strong>restart</strong>"
    assert_equal({ "id" => @user.id, "name" => "Canvas Me" }, body["last_edited_by"])

    revision = canvas.revisions.sole
    assert_equal [ 1, @user ], [ revision.version, revision.editor ]
    assert_includes revision.body.to_s, "<strong>restart</strong>"

    updates = broadcasts.select { |b| b[:payload][:type] == "document_update" }
    assert_equal [ @user.id, @other.id, @outsider.id ].sort, updates.map { |b| b[:user].id }.sort
    assert_equal({ type: "document_update", channel_id: @channel.id, document_id: canvas.id, version: 1 }, updates.first[:payload])
    assert_equal "Canvas", canvas.title
  end

  test "another member edits on top of the latest version" do
    save("<div>First</div>", version: 0)
    log_in_as @other

    save("<div>Second</div>", version: 1)

    assert_response :success
    assert_equal 2, response.parsed_body.dig("canvas", "version")
    assert_equal "Canvas Other", response.parsed_body.dig("canvas", "last_edited_by", "name")
    assert_equal [ 2, 1 ], @channel.reload.canvas.revisions.newest_first.pluck(:version)
  end

  test "a save based on an older version is a 409 with the current canvas, and changes nothing" do
    save("<div>First</div>", version: 0)
    save("<div>Second</div>", version: 1)

    save("<div>Mine, from version 1</div>", version: 1)

    assert_response :conflict
    canvas = response.parsed_body["canvas"]
    assert_equal 2, canvas["version"]
    assert_includes canvas["body"], "Second"
    assert_equal 2, @channel.reload.canvas.revisions.count
    assert_includes @channel.canvas.body.to_s, "Second"
  end

  test "a first save from version 0 after someone else created the canvas is a 409" do
    ChannelDocument.save_canvas_edit!(channel: @channel, user: @other, body: "<div>Theirs</div>", base_version: 0)

    save("<div>Mine</div>", version: 0)

    assert_response :conflict
    assert_equal 1, response.parsed_body.dig("canvas", "version")
    assert_includes @channel.reload.canvas.body.to_s, "Theirs"
  end

  test "a save without a version or body is refused" do
    put path, params: { body: "<div>x</div>" }, as: :json
    assert_response :unprocessable_entity
    put path, params: { version: 0 }, as: :json
    assert_response :unprocessable_entity
    assert_nil @channel.reload.canvas
  end

  test "a body over 256 KB is refused" do
    save("<div>#{"x" * 300.kilobytes}</div>", version: 0)

    assert_response :unprocessable_entity
    assert_nil @channel.reload.canvas
    assert_equal 0, ChannelDocumentRevision.count
  end

  test "script in the body is stripped when it is read back" do
    save("<div>Hi<script>alert(1)</script><img src=x onerror=alert(2)></div>", version: 0)

    get path, as: :json

    html = response.parsed_body.dig("canvas", "body")
    assert_includes html, "Hi"
    assert_not_includes html, "<script"
    assert_not_includes html, "onerror"
  end

  test "people outside a public channel can read its canvas for the preview, and get a 404 for saving" do
    save("<div>Public notes</div>", version: 0)
    log_in_as @outsider

    get path, as: :json
    assert_response :success
    assert_includes response.parsed_body.dig("canvas", "body"), "Public notes"
    get "#{path}/revisions", as: :json
    assert_response :success

    save("<div>Mine now</div>", version: 1)
    assert_response :not_found
    assert_equal 1, @channel.reload.canvas.lock_version
  end

  test "a private channel's canvas is a 404 for non-members, and its updates reach only members" do
    @channel.update!(kind: :private_channel)
    broadcasts = capture_broadcasts { save("<div>Secret</div>", version: 0) }
    assert_equal [ @user.id, @other.id ].sort, broadcasts.map { |b| b[:user].id }.sort
    revision = @channel.canvas.revisions.sole

    log_in_as @outsider
    get path, as: :json
    assert_response :not_found
    get "#{path}/revisions", as: :json
    assert_response :not_found
    get "#{path}/revisions/#{revision.id}", as: :json
    assert_response :not_found
    save("<div>Mine</div>", version: 1)
    assert_response :not_found
  end

  test "another organization's channel is a 404, even for one of its members" do
    elsewhere = Organization.create!(name: "Canvas Elsewhere Org")
    @created_objects << elsewhere
    OrganizationMembership.create!(user: @user, organization: elsewhere, role: "member")
    channel = Channel.create!(name: "canvas-elsewhere", organization: elsewhere, created_by: @user)
    ChannelMembership.create!(user: @user, channel: channel)
    ChannelDocument.save_canvas_edit!(channel: channel, user: @user, body: "<div>Elsewhere</div>", base_version: 0)

    get path(channel), as: :json
    assert_response :not_found
    get "#{path(channel)}/revisions", as: :json
    assert_response :not_found
    save("<div>Crossed</div>", version: 1, channel: channel)
    assert_response :not_found
    assert_equal 1, channel.canvas.reload.lock_version
  end

  test "an archived channel's canvas can be read but not saved" do
    save("<div>Kept</div>", version: 0)
    @channel.update!(archived_at: Time.current)

    get path, as: :json
    assert_response :success
    save("<div>Changed</div>", version: 1)
    assert_response :forbidden
    assert_equal 1, @channel.reload.canvas.lock_version
  end

  test "a deleted channel's canvas is gone" do
    save("<div>Kept</div>", version: 0)
    @channel.update!(deleted_at: Time.current)

    get path, as: :json

    assert_response :not_found
  end

  test "the history lists revisions newest first, a page at a time, and shows one" do
    (ChannelDocumentRevision::PAGE_SIZE + 2).times do |i|
      save("<div>Version #{i + 1}</div>", version: i)
    end

    get "#{path}/revisions", as: :json
    assert_response :success
    first_page = response.parsed_body
    assert_equal (3..22).to_a.reverse, first_page["revisions"].map { |r| r["version"] }
    assert first_page["has_more"]
    assert_equal({ "id" => @user.id, "name" => "Canvas Me" }, first_page["revisions"].first["editor"])
    assert_nil first_page["revisions"].first["body"]

    get "#{path}/revisions", params: { before: 3 }, as: :json
    assert_equal [ 2, 1 ], response.parsed_body["revisions"].map { |r| r["version"] }
    assert_not response.parsed_body["has_more"]

    first = @channel.canvas.revisions.find_by!(version: 1)
    get "#{path}/revisions/#{first.id}", as: :json
    assert_response :success
    assert_equal 1, response.parsed_body.dig("revision", "version")
    assert_includes response.parsed_body.dig("revision", "body"), "Version 1"
  end

  test "a revision of another channel's canvas is not found through this one" do
    other_channel = create_channel("canvas-api-elsewhere")
    ChannelMembership.create!(user: @user, channel: other_channel)
    canvas = ChannelDocument.save_canvas_edit!(channel: other_channel, user: @user, body: "<div>Other</div>", base_version: 0)
    save("<div>Here</div>", version: 0)

    get "#{path}/revisions/#{canvas.revisions.sole.id}", as: :json

    assert_response :not_found
  end

  test "a channel without a canvas has no history" do
    get "#{path}/revisions", as: :json

    assert_response :success
    assert_equal({ "success" => true, "revisions" => [], "has_more" => false }, response.parsed_body)
  end

  test "it is the channel's first document, whatever documents were made after it" do
    first = ChannelDocument.create_for!(channel: @channel, user: @other, title: "Runbook", body: "<div>First doc</div>")
    ChannelDocument.create_for!(channel: @channel, user: @user, title: "Later", body: "<div>Later doc</div>")

    get path, as: :json
    assert_includes response.parsed_body.dig("canvas", "body"), "First doc"

    save("<div>Edited through the canvas</div>", version: 1)
    assert_response :success
    assert_equal 2, first.reload.lock_version
    assert_includes first.body.to_s, "Edited through the canvas"
    assert_equal 2, @channel.documents.count

    get "#{path}/revisions", as: :json
    assert_equal [ 2, 1 ], response.parsed_body["revisions"].map { |r| r["version"] }
  end
end
