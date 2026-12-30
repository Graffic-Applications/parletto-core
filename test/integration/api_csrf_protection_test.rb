require "test_helper"

# The React app calls /api/v1 with the session cookie, so a write
# needs the page's CSRF token; a bot token is its own credential and needs
# none. Forgery protection is off in tests, so these turn it on.
class ApiCsrfProtectionTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("api-csrf-owner@example.com", "Csrf Owner")
    @organization = create_organization("Api Csrf Org")
    @channel = create_channel("api-csrf-room")
    @user.ensure_membership_in(@channel)
    @message = Message.create!(user: @user, channel: @channel, content: "<div>Pin me</div>")

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Csrf bot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)

    log_in_as(@user)

    @original_forgery_protection = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
  end

  def teardown
    ActionController::Base.allow_forgery_protection = @original_forgery_protection
  end

  # The token the SPA sends, from the meta tag of the page it runs in
  def page_csrf_token
    get organization_organization_root_path(@organization)
    assert_response :success
    token = response.body[/<meta name="csrf-token" content="([^"]+)"/, 1]
    assert token, "the page has a csrf-token meta tag"
    token
  end

  def pin(headers: {})
    post "/api/v1/channels/#{@channel.id}/pins", params: { message_id: @message.id }, headers: headers, as: :json
  end

  test "a session-cookie write without the CSRF token is a 422 and changes nothing" do
    assert_no_difference -> { @channel.pins.count } do
      pin
    end

    assert_response :unprocessable_entity
    assert_equal({ "success" => false, "errors" => [ "Your session expired. Please try again." ], "code" => "invalid_csrf_token" }, response.parsed_body)
  end

  test "a session-cookie write with the page's CSRF token succeeds" do
    token = page_csrf_token

    assert_difference -> { @channel.pins.count }, 1 do
      pin(headers: { "X-CSRF-Token" => token })
    end

    assert_response :success
  end

  test "a session-cookie write with a wrong CSRF token is a 422" do
    page_csrf_token

    assert_no_difference -> { @channel.pins.count } do
      pin(headers: { "X-CSRF-Token" => "not-the-token" })
    end

    assert_response :unprocessable_entity
  end

  # The Android app opened offline from the page its service worker kept,
  # after a cold start dropped the session cookie: the page's token is the
  # old session's. The 422 says so, and the session's own token from
  # /api/v1/csrf_token makes the write go (lib/utils/csrf.ts, PCORE-892).
  test "a page's token from a dropped session is a coded 422 and the session's token works" do
    stale = page_csrf_token
    cookies.delete("_chat_app_session")
    headers = { "X-Parletto-Organization-Id" => @organization.id.to_s }

    assert_no_difference -> { @channel.pins.count } do
      pin(headers: headers.merge("X-CSRF-Token" => stale))
    end
    assert_response :unprocessable_entity
    assert_equal "invalid_csrf_token", response.parsed_body["code"]

    get "/api/v1/csrf_token", headers: headers, as: :json
    assert_response :success
    assert_difference -> { @channel.pins.count }, 1 do
      pin(headers: headers.merge("X-CSRF-Token" => response.parsed_body["token"]))
    end
    assert_response :success
  end

  # request.format.json? passes for a .json path, so an ordinary
  # form could reach the API; the token is what stops it
  test "a form post to a .json path with the session cookie is a 422" do
    assert_no_difference -> { @channel.pins.count } do
      post "/api/v1/channels/#{@channel.id}/pins.json", params: { message_id: @message.id }
    end

    assert_response :unprocessable_entity
  end

  test "an Authorization header that isn't a bot token doesn't skip the check" do
    assert_no_difference -> { @channel.pins.count } do
      pin(headers: { "Authorization" => "Bearer something-else" })
    end

    assert_response :unprocessable_entity
  end

  test "a bot token write without a CSRF token succeeds" do
    reset!

    assert_difference -> { @channel.pins.count }, 1 do
      pin(headers: { "Authorization" => "Bearer #{@bot.token}" })
    end

    assert_response :success
  end

  test "a bot token write with the session cookie and no CSRF token still succeeds as the bot" do
    assert_difference -> { @channel.pins.count }, 1 do
      pin(headers: { "Authorization" => "Bearer #{@bot.token}" })
    end

    assert_response :success
    assert_equal @bot.user, @channel.pins.order(:id).last.pinned_by
  end

  test "a revoked bot token is still a 401, not a 422" do
    token = @bot.token
    @bot.revoke!
    reset!

    pin(headers: { "Authorization" => "Bearer #{token}" })

    assert_response :unauthorized
  end

  test "reads need no CSRF token" do
    get "/api/v1/channels/#{@channel.id}/pins", as: :json

    assert_response :success
  end

  test "a write to an unmatched API path is still a 404 without a CSRF token" do
    post "/api/v1/no-such-thing", as: :json

    assert_response :not_found
    assert_equal({ "success" => false, "errors" => [ "Not found" ] }, response.parsed_body)
  end
end
