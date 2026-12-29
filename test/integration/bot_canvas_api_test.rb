require "test_helper"

# With a bot token, the Canvas endpoints people use work in a channel the
# bot is in, as for any member: read the Canvas and its history, and save it
# against the version the edit started from. Archived channels are read-only,
# and a channel the bot isn't in is a 404.
class BotCanvasApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bot-canvas-owner@example.com", "Canvas Owner")
    @organization = create_organization("Bot Canvas Org")
    @channel = create_channel("bot-canvas-room")
    @other_channel = create_channel("bot-canvas-other-room")
    @user.ensure_membership_in(@channel)
    @user.ensure_membership_in(@other_channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Canvas bot")
    @bot.save!
    @token = @bot.token
    @bot.user.ensure_membership_in(@channel)
  end

  def auth
    { "Authorization" => "Bearer #{@token}" }
  end

  def path(channel = @channel)
    "/api/v1/channels/#{channel.id}/canvas"
  end

  def save(body, version:, channel: @channel)
    put path(channel), params: { body: body, version: version }, headers: auth, as: :json
  end

  test "a bot reads a channel without a canvas as an empty one at version 0, as a read" do
    get path, headers: auth, as: :json

    assert_response :success
    assert_equal({ "channel_id" => @channel.id, "version" => 0, "body" => "", "last_edited_by" => nil, "updated_at" => nil },
      response.parsed_body["canvas"])
    assert_equal Api::V1::BaseController::BOT_READ_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
  end

  test "a bot saves the canvas as a write, with a revision by its user, and people read it" do
    save("<div>Plan: <strong>ship</strong></div>", version: 0)

    assert_response :success
    assert_equal Api::V1::BaseController::BOT_WRITE_LIMIT.to_s, response.headers["X-RateLimit-Limit"]
    body = response.parsed_body["canvas"]
    assert_equal 1, body["version"]
    assert_includes body["body"], "<strong>ship</strong>"
    assert_equal({ "id" => @bot.user.id, "name" => "Canvas bot" }, body["last_edited_by"])
    revision = @channel.reload.canvas.revisions.sole
    assert_equal [ 1, @bot.user ], [ revision.version, revision.editor ]

    log_in_as @user
    get path, as: :json
    assert_response :success
    assert_includes response.parsed_body.dig("canvas", "body"), "<strong>ship</strong>"
  end

  test "a save from a stale version is a 409 in the bot error shape, and changes nothing" do
    save("<div>First</div>", version: 0)
    save("<div>Second</div>", version: 1)

    save("<div>Mine, from version 1</div>", version: 1)

    assert_response :conflict
    assert_equal false, response.parsed_body["success"]
    assert_equal [ "Someone else saved the canvas since you started editing" ], response.parsed_body["errors"]
    canvas = @channel.reload.canvas
    assert_equal 2, canvas.lock_version
    assert_includes canvas.body.to_s, "Second"
  end

  test "a save without a version or a body is a 422" do
    put path, params: { body: "<div>No version</div>" }, headers: auth, as: :json
    assert_response :unprocessable_entity

    put path, params: { version: 0 }, headers: auth, as: :json
    assert_response :unprocessable_entity
    assert_nil @channel.reload.canvas
  end

  # A bot's user is in no organization, so it sees only the channels it
  # was added to, as for messages
  test "a channel the bot isn't in is a 404, public or not" do
    get path(@other_channel), headers: auth, as: :json
    assert_response :not_found

    get "#{path(@other_channel)}/revisions", headers: auth, as: :json
    assert_response :not_found

    save("<div>Not mine</div>", version: 0, channel: @other_channel)
    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Resource not found" ] }, response.parsed_body)
    assert_nil @other_channel.reload.canvas
  end

  test "an archived channel's canvas can be read but not saved" do
    @channel.update!(archived_at: Time.current)

    get path, headers: auth, as: :json
    assert_response :success

    save("<div>Too late</div>", version: 0)
    assert_response :forbidden
    assert_equal({ "success" => false, "errors" => [ "This channel is archived, so its canvas can't be changed" ] },
      response.parsed_body)
    assert_nil @channel.reload.canvas
  end

  test "a bot lists the canvas's revisions and reads one" do
    save("<div>First</div>", version: 0)
    save("<div>Second</div>", version: 1)

    get "#{path}/revisions", headers: auth, as: :json
    assert_response :success
    assert_equal [ 2, 1 ], response.parsed_body["revisions"].map { |r| r["version"] }
    assert_equal false, response.parsed_body["has_more"]

    first = @channel.reload.canvas.revisions.find_by!(version: 1)
    get "#{path}/revisions/#{first.id}", headers: auth, as: :json
    assert_response :success
    assert_equal 1, response.parsed_body.dig("revision", "version")
    assert_equal "Canvas bot", response.parsed_body.dig("revision", "editor", "name")
    assert_includes response.parsed_body.dig("revision", "body"), "First"
  end

  test "a revoked token is a 401" do
    @bot.revoke!

    get path, headers: auth, as: :json
    assert_response :unauthorized
  end
end
