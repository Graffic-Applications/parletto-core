require "test_helper"

# The bookmarks bar under a channel's header.
# GET/POST /api/v1/channels/:id/bookmarks and PATCH/DELETE
# /api/v1/channels/:id/bookmarks/:bookmark_id are for members of the channel
# only. Archived channels are read-only.
class ChannelBookmarksApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bookmarks-api-me@example.com", "Bookmarks Me")
    @other = create_user("bookmarks-api-other@example.com", "Bookmarks Other")
    @outsider = create_user("bookmarks-api-outsider@example.com", "Bookmarks Outsider")
    @organization = create_organization("Bookmarks Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
    @channel = create_channel("bookmarks-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def path(channel = @channel, bookmark = nil)
    [ "/api/v1/channels/#{channel.id}/bookmarks", bookmark&.id ].compact.join("/")
  end

  def add(title: "Runbook", url: "https://example.com/runbook", channel: @channel)
    post path(channel), params: { title: title, url: url }, as: :json
  end

  def existing(title: "Dashboard", url: "https://grafana.example.com/d/1", by: @other)
    @channel.channel_bookmarks.create!(title: title, url: url, created_by: by)
  end

  def capture_broadcasts(&block)
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }, &block)
    broadcasts
  end

  test "a member adds a bookmark, recording who added it, and the channel hears about it" do
    broadcasts = capture_broadcasts { add }

    assert_response :created
    bookmark = ChannelBookmark.sole
    assert_equal [ @channel, @user, "Runbook", "https://example.com/runbook" ],
      [ bookmark.channel, bookmark.created_by, bookmark.title, bookmark.url ]
    body = response.parsed_body["bookmark"]
    assert_equal "Runbook", body["title"]
    assert_equal "Bookmarks Me", body.dig("created_by", "name")

    updates = broadcasts.select { |b| b[:payload][:type] == "bookmark_update" }
    assert_equal [ @user.id, @other.id, @outsider.id ].sort, updates.map { |b| b[:user].id }.sort
    assert_equal({ type: "bookmark_update", channel_id: @channel.id }, updates.first[:payload])
  end

  test "a private channel's bookmark updates reach only its members" do
    @channel.update!(kind: :private_channel)

    broadcasts = capture_broadcasts { add }

    assert_equal [ @user.id, @other.id ].sort, broadcasts.map { |b| b[:user].id }.sort
  end

  test "the list is in bar order and the title comes back as stored text" do
    existing(title: "<img src=x onerror=alert(1)>")
    existing(title: "Second", url: "https://example.com/2")

    get path, as: :json

    assert_response :success
    assert_equal [ "<img src=x onerror=alert(1)>", "Second" ], response.parsed_body["bookmarks"].map { |b| b["title"] }
  end

  test "javascript:, data: and other non-http URLs are refused" do
    [ "javascript:alert(1)", "data:text/html,hi", "ftp://example.com", "example.com" ].each do |url|
      add(url: url)
      assert_response :unprocessable_entity
      assert_includes response.parsed_body["errors"], "Url must start with http:// or https://"
    end
    assert_equal 0, ChannelBookmark.count
  end

  test "a title over 80 characters is refused" do
    add(title: "x" * 81)

    assert_response :unprocessable_entity
    assert_equal 0, ChannelBookmark.count
  end

  test "the 51st bookmark is refused" do
    50.times { |i| existing(title: "Link #{i}", url: "https://example.com/#{i}") }

    add

    assert_response :unprocessable_entity
    assert_includes response.parsed_body["errors"], "A channel can have at most 50 bookmarks"
    assert_equal 50, @channel.channel_bookmarks.count
  end

  test "any member can edit or remove a bookmark someone else added" do
    bookmark = existing

    patch path(@channel, bookmark), params: { title: "Grafana", url: "https://grafana.example.com/d/2" }, as: :json
    assert_response :success
    assert_equal [ "Grafana", "https://grafana.example.com/d/2" ], bookmark.reload.slice(:title, :url).values
    assert_equal @other, bookmark.created_by

    patch path(@channel, bookmark), params: { url: "javascript:alert(1)" }, as: :json
    assert_response :unprocessable_entity
    assert_equal "https://grafana.example.com/d/2", bookmark.reload.url

    broadcasts = capture_broadcasts { delete path(@channel, bookmark), as: :json }
    assert_response :success
    assert_not ChannelBookmark.exists?(bookmark.id)
    assert broadcasts.any? { |b| b[:payload][:type] == "bookmark_update" }
  end

  test "a member moves a bookmark with position, and the channel hears about it" do
    first = existing(title: "First")
    second = existing(title: "Second", url: "https://example.com/2")
    third = existing(title: "Third", url: "https://example.com/3")

    broadcasts = capture_broadcasts { patch path(@channel, third), params: { position: 0 }, as: :json }

    assert_response :success
    assert_equal 0, response.parsed_body.dig("bookmark", "position")
    assert_equal [ third, first, second ], @channel.channel_bookmarks.ordered.to_a
    assert broadcasts.any? { |b| b[:payload][:type] == "bookmark_update" }

    # A title and a position in one request
    patch path(@channel, third), params: { title: "Last", position: "2" }, as: :json
    assert_response :success
    assert_equal [ "First", "Second", "Last" ], @channel.channel_bookmarks.ordered.pluck(:title)

    [ -1, "1.5", "left" ].each do |position|
      patch path(@channel, first), params: { position: position }, as: :json
      assert_response :unprocessable_entity
      assert_includes response.parsed_body["errors"], "Position must be a whole number of 0 or more"
    end
    assert_equal [ "First", "Second", "Last" ], @channel.channel_bookmarks.ordered.pluck(:title)
  end

  test "people outside a public channel can list its bookmarks for the preview, and get a 404 for every change" do
    bookmark = existing
    log_in_as @outsider

    get path, as: :json
    assert_response :success
    assert_equal [ "Dashboard" ], response.parsed_body["bookmarks"].map { |b| b["title"] }
    add
    assert_response :not_found
    patch path(@channel, bookmark), params: { title: "Mine now" }, as: :json
    assert_response :not_found
    patch path(@channel, bookmark), params: { position: 0 }, as: :json
    assert_response :not_found
    delete path(@channel, bookmark), as: :json
    assert_response :not_found
    assert_equal "Dashboard", bookmark.reload.title
  end

  test "a bookmark from another channel is not found through this one" do
    other_channel = create_channel("bookmarks-api-elsewhere")
    ChannelMembership.create!(user: @user, channel: other_channel)
    elsewhere = other_channel.channel_bookmarks.create!(title: "Elsewhere", url: "https://example.com", created_by: @user)

    delete path(@channel, elsewhere), as: :json

    assert_response :not_found
    assert ChannelBookmark.exists?(elsewhere.id)
  end

  test "an archived channel's bookmarks can be read but not changed" do
    bookmark = existing
    @channel.update!(archived_at: Time.current)

    get path, as: :json
    assert_response :success
    assert_equal 1, response.parsed_body["bookmarks"].size

    add
    assert_response :forbidden
    patch path(@channel, bookmark), params: { title: "Changed" }, as: :json
    assert_response :forbidden
    patch path(@channel, bookmark), params: { position: 0 }, as: :json
    assert_response :forbidden
    delete path(@channel, bookmark), as: :json
    assert_response :forbidden
    assert_equal [ "Dashboard" ], @channel.channel_bookmarks.pluck(:title)
  end

  test "a deleted channel's bookmarks are gone" do
    existing
    @channel.update!(deleted_at: Time.current)

    get path, as: :json

    assert_response :not_found
  end
end
