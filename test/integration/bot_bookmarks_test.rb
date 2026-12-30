require "test_helper"

# With a bot token, the bookmarks endpoints people use work in a
# channel the bot is in, as for any member: list, add, edit and remove, its
# own bookmarks or anyone's. Archived channels stay read-only, and a channel
# the bot isn't in is a 404.
class BotBookmarksTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-bookmarks-owner@example.com", "Bookmarks Owner")
    @organization = create_organization("Bot Bookmarks Org")
    @channel = create_channel("bot-bookmarks-room")
    @other_channel = create_channel("bot-bookmarks-other-room")
    @user.ensure_membership_in(@channel)
    @user.ensure_membership_in(@other_channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Project bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def path(channel = @channel, bookmark = nil)
    [ "/api/v1/channels/#{channel.id}/bookmarks", bookmark&.id ].compact.join("/")
  end

  def add(title: "PR #42", url: "https://github.com/acme/app/pull/42", channel: @channel)
    post path(channel), params: { title: title, url: url }, headers: auth, as: :json
  end

  def existing(channel: @channel, by: @user)
    channel.channel_bookmarks.create!(title: "Dashboard", url: "https://grafana.example.com/d/1", created_by: by)
  end

  # The bookmark_update broadcasts sent in the block
  def bookmark_updates
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user, payload ] if payload[:type] == "bookmark_update" }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  test "a bot adds a bookmark, people see it in the bar and hear about it" do
    updates = bookmark_updates { add }

    assert_response :created
    assert_equal true, response.parsed_body["success"]
    assert_equal "PR #42", response.parsed_body.dig("bookmark", "title")
    assert_equal "Project bot", response.parsed_body.dig("bookmark", "created_by", "name")
    assert_equal @bot.user, ChannelBookmark.sole.created_by
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]

    assert_includes updates.map(&:first), @user
    assert_equal({ type: "bookmark_update", channel_id: @channel.id }, updates.first.last)

    log_in_as @user
    get path, as: :json
    assert_response :success
    assert_equal [ "PR #42" ], response.parsed_body["bookmarks"].map { |b| b["title"] }
  end

  test "a bot lists its channel's bookmarks as a read" do
    existing

    get path, headers: auth, as: :json

    assert_response :success
    assert_equal [ "Dashboard" ], response.parsed_body["bookmarks"].map { |b| b["title"] }
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "a bot edits and removes a bookmark, anyone's, as any member can" do
    bookmark = existing(by: @user)

    updates = bookmark_updates do
      patch path(@channel, bookmark), params: { url: "https://grafana.example.com/d/2" }, headers: auth, as: :json
    end

    assert_response :success
    assert_equal "https://grafana.example.com/d/2", bookmark.reload.url
    assert_equal @user, bookmark.created_by
    assert_includes updates.map(&:first), @user

    updates = bookmark_updates { delete path(@channel, bookmark), headers: auth, as: :json }

    assert_response :success
    assert_equal({ "success" => true }, response.parsed_body)
    assert_not ChannelBookmark.exists?
    assert_includes updates.map(&:first), @user
  end

  test "a bot moves a bookmark to the front of the bar" do
    first = existing(by: @user)
    second = existing(by: @user)

    patch path(@channel, second), params: { position: 0 }, headers: auth, as: :json

    assert_response :success
    assert_equal 0, response.parsed_body.dig("bookmark", "position")
    assert_equal [ second, first ], @channel.channel_bookmarks.ordered.to_a
  end

  test "an invalid bookmark is a 422 in the bot error shape" do
    add(url: "javascript:alert(1)")

    assert_response :unprocessable_entity
    assert_equal false, response.parsed_body["success"]
    assert response.parsed_body["errors"].any? { |error| error.include?("http") }
    assert_not ChannelBookmark.exists?
  end

  test "a channel the bot isn't in is a 404, public or not" do
    bookmark = existing(channel: @other_channel)

    get path(@other_channel), headers: auth, as: :json
    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)

    add(channel: @other_channel)
    assert_response :not_found

    patch path(@other_channel, bookmark), params: { title: "Mine now" }, headers: auth, as: :json
    assert_response :not_found

    delete path(@other_channel, bookmark), headers: auth, as: :json
    assert_response :not_found
    assert_equal "Dashboard", bookmark.reload.title
  end

  test "a bookmark from another channel is a 404" do
    bookmark = existing(channel: @other_channel)

    delete path(@channel, bookmark), headers: auth, as: :json

    assert_response :not_found
    assert ChannelBookmark.exists?(bookmark.id)
  end

  test "a bot can't add a bookmark in another organization" do
    home = @organization
    @organization = create_organization("Bot Bookmarks Other Org")
    foreign = create_channel("foreign-room")
    @organization = home
    @bot.user.ensure_membership_in(foreign)

    add(channel: foreign)

    assert_response :not_found
    assert_not ChannelBookmark.exists?
  end

  test "an archived channel's bookmarks can be read but not changed" do
    bookmark = existing
    @channel.update!(archived_at: Time.current)

    get path, headers: auth, as: :json
    assert_response :success

    add
    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "This channel is archived, so its bookmarks can't be changed" ] },
      response.parsed_body)

    patch path(@channel, bookmark), params: { title: "Renamed" }, headers: auth, as: :json
    assert_response :forbidden

    delete path(@channel, bookmark), headers: auth, as: :json
    assert_response :forbidden
    assert_equal [ "Dashboard" ], ChannelBookmark.pluck(:title)
  end
end
