require "test_helper"

# The Docs tab. /api/v1/channels/:channel_id/documents(/:id(/revisions(/:revision_id))):
# readable by anyone who can see the channel, made, saved and deleted by its
# members, each document saved against the version the edit started from.
# Archived channels are read-only. People only: bots have the canvas API.
class ChannelDocumentsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("documents-api-me@example.com", "Docs Me")
    @other = create_user("documents-api-other@example.com", "Docs Other")
    @outsider = create_user("documents-api-outsider@example.com", "Docs Outsider")
    @organization = create_organization("Documents Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
    @channel = create_channel("documents-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def path(channel = @channel)
    "/api/v1/channels/#{channel.id}/documents"
  end

  def create_document(title: "Plan", body: "<div>Plan body</div>")
    post path, params: { title: title, body: body }, as: :json
    response.parsed_body["document"]
  end

  def capture_broadcasts(&block)
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }, &block)
    broadcasts
  end

  test "a member makes documents, the list has them oldest first without bodies, and the channel hears of each" do
    broadcasts = capture_broadcasts do
      create_document(title: "Plan")
      assert_response :created
      create_document(title: "Notes", body: "")
    end

    get path, as: :json

    assert_response :success
    documents = response.parsed_body["documents"]
    assert_equal [ "Plan", "Notes" ], documents.map { |d| d["title"] }
    assert_equal [ 1, 1 ], documents.map { |d| d["version"] }
    assert_equal({ "id" => @user.id, "name" => "Docs Me" }, documents.first["last_edited_by"])
    assert_equal({ "id" => @user.id, "name" => "Docs Me" }, documents.first["created_by"])
    assert documents.first["can_delete"]
    assert_nil documents.first["body"]
    plan = @channel.documents.first
    assert_equal({ type: "document_update", channel_id: @channel.id, document_id: plan.id, version: 1 },
      broadcasts.find { |b| b[:user] == @other }[:payload])
  end

  test "a new document without a title is Untitled, and one over 120 characters is refused" do
    post path, params: {}, as: :json
    assert_response :created
    assert_equal [ "Untitled", "" ], response.parsed_body["document"].values_at("title", "body")

    post path, params: { title: "x" * 121 }, as: :json
    assert_response :unprocessable_entity
    assert_equal 1, @channel.documents.count
  end

  test "a document reads with its body rendered and stripped of script" do
    created = create_document(body: "<div>Hi <strong>all</strong><script>alert(1)</script></div>")

    get "#{path}/#{created["id"]}", as: :json

    assert_response :success
    document = response.parsed_body["document"]
    assert_includes document["body"], "<strong>all</strong>"
    assert_not_includes document["body"], "<script"
    assert_equal [ "Plan", 1 ], document.values_at("title", "version")
  end

  test "saving a document moves its version on, and a stale one is a 409 with the current document" do
    created = create_document
    url = "#{path}/#{created["id"]}"

    broadcasts = capture_broadcasts { put url, params: { title: "Plan v2", body: "<div>Second</div>", version: 1 }, as: :json }
    assert_response :success
    assert_equal [ "Plan v2", 2 ], response.parsed_body["document"].values_at("title", "version")
    assert_equal [ "document_update" ], broadcasts.map { |b| b[:payload][:type] }.uniq

    log_in_as @other
    put url, params: { body: "<div>Mine, from 1</div>", version: 1 }, as: :json
    assert_response :conflict
    assert_equal [ 2, "Plan v2" ], response.parsed_body["document"].values_at("version", "title")
    assert_includes response.parsed_body.dig("document", "body"), "Second"

    put url, params: { title: "Renamed only", version: 2 }, as: :json
    assert_response :success
    document = @channel.documents.find(created["id"])
    assert_equal [ 3, "Renamed only", @other ], [ document.lock_version, document.title, document.last_edited_by ]
    assert_includes document.body.to_s, "Second"
  end

  test "a save needs a version and a title or body" do
    url = "#{path}/#{create_document["id"]}"

    put url, params: { body: "<div>x</div>" }, as: :json
    assert_response :unprocessable_entity
    put url, params: { version: 1 }, as: :json
    assert_response :unprocessable_entity
    put url, params: { body: "<div>#{"x" * 300.kilobytes}</div>", version: 1 }, as: :json
    assert_response :unprocessable_entity
    assert_equal 1, @channel.documents.sole.lock_version
  end

  test "the history of a document lists its own revisions and shows one" do
    first = create_document(title: "First", body: "<div>Version 1</div>")
    put "#{path}/#{first["id"]}", params: { body: "<div>Version 2</div>", version: 1 }, as: :json
    other = create_document(title: "Other")

    get "#{path}/#{first["id"]}/revisions", as: :json
    assert_response :success
    revisions = response.parsed_body["revisions"]
    assert_equal [ 2, 1 ], revisions.map { |r| r["version"] }
    assert_not response.parsed_body["has_more"]

    get "#{path}/#{first["id"]}/revisions/#{revisions.last["id"]}", as: :json
    assert_response :success
    assert_includes response.parsed_body.dig("revision", "body"), "Version 1"

    other_revision = ChannelDocument.find(other["id"]).revisions.sole
    get "#{path}/#{first["id"]}/revisions/#{other_revision.id}", as: :json
    assert_response :not_found
  end

  test "whoever made a document deletes it, another member can't, and the channel hears it" do
    created = create_document
    log_in_as @other
    delete "#{path}/#{created["id"]}", as: :json
    assert_response :forbidden

    log_in_as @user
    broadcasts = capture_broadcasts { delete "#{path}/#{created["id"]}", as: :json }
    assert_response :success
    assert_not ChannelDocument.exists?(created["id"])
    assert_equal true, broadcasts.first[:payload][:deleted]
  end

  test "people outside a public channel read its documents, and get a 404 for changing them" do
    created = create_document
    log_in_as @outsider

    get path, as: :json
    assert_response :success
    assert_equal false, response.parsed_body["documents"].sole["can_delete"]
    get "#{path}/#{created["id"]}", as: :json
    assert_response :success

    post path, params: { title: "Mine" }, as: :json
    assert_response :not_found
    put "#{path}/#{created["id"]}", params: { body: "<div>Mine</div>", version: 1 }, as: :json
    assert_response :not_found
    delete "#{path}/#{created["id"]}", as: :json
    assert_response :not_found
  end

  test "a private channel's documents are a 404 for non-members" do
    created = create_document
    @channel.update!(kind: :private_channel)
    log_in_as @outsider

    get path, as: :json
    assert_response :not_found
    get "#{path}/#{created["id"]}", as: :json
    assert_response :not_found
    get "#{path}/#{created["id"]}/revisions", as: :json
    assert_response :not_found
  end

  test "another channel's document is not found through this one" do
    other_channel = create_channel("documents-api-elsewhere")
    ChannelMembership.create!(user: @user, channel: other_channel)
    elsewhere = ChannelDocument.create_for!(channel: other_channel, user: @user, title: "Elsewhere")

    get "#{path}/#{elsewhere.id}", as: :json
    assert_response :not_found
    put "#{path}/#{elsewhere.id}", params: { title: "Crossed", version: 1 }, as: :json
    assert_response :not_found
    assert_equal "Elsewhere", elsewhere.reload.title
  end

  test "an archived channel's documents can be read but not made, saved or deleted" do
    created = create_document
    @channel.update!(archived_at: Time.current)

    get "#{path}/#{created["id"]}", as: :json
    assert_response :success
    post path, params: { title: "New" }, as: :json
    assert_response :forbidden
    put "#{path}/#{created["id"]}", params: { title: "New", version: 1 }, as: :json
    assert_response :forbidden
    delete "#{path}/#{created["id"]}", as: :json
    assert_response :forbidden
    assert_equal [ "Plan", 1 ], @channel.documents.sole.then { |d| [ d.title, d.lock_version ] }
  end

  test "the canvas API reads and saves the first document" do
    first = create_document(title: "Runbook", body: "<div>Runbook body</div>")
    create_document(title: "Second")

    get "/api/v1/channels/#{@channel.id}/canvas", as: :json
    assert_includes response.parsed_body.dig("canvas", "body"), "Runbook body"
    assert_equal 1, response.parsed_body.dig("canvas", "version")
    assert_equal first["id"], @channel.canvas.id
  end

  test "a bot token can't use the documents API yet" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Docs bot")
    bot.save!
    bot.user.ensure_membership_in(@channel)

    get path, headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json

    assert_not_equal 200, response.status
    assert_nil response.parsed_body["documents"]
  end
end
