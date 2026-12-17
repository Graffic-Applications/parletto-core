require "test_helper"
require "test_helpers/native_push_test_helper"

# The iOS or Android app registers its APNs or FCM token from Settings →
# Notifications. /api/v1/native_push/platforms says which platforms this
# server can push to; /api/v1/native_push_devices stores or removes the
# token, tied to the session, and /test sends this device one notification.
class NativePushDevicesApiTest < ActionDispatch::IntegrationTest
  include NativePushTestHelper

  IOS_TOKEN = "a" * 64
  ANDROID_TOKEN = "dGVzdA:APA91bH-fcm_token.1234".freeze

  def setup
    @created_objects = []
    @user = create_user("native-me@example.com", "Native Me")
    @other = create_user("native-other@example.com", "Native Other")
    @organization = create_organization("Native Push Devices Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    NativePush.reset!
  end

  def teardown
    NativePush.reset!
  end

  def register(platform: "ios", token: IOS_TOKEN, headers: {}, **extra)
    post "/api/v1/native_push_devices", params: { native_push_device: { platform: platform, token: token, **extra } },
      headers: { "User-Agent" => "Mozilla/5.0 ParlettoApp/0.1" }.merge(headers), as: :json
  end

  def unregister(token = IOS_TOKEN, headers: {})
    delete "/api/v1/native_push_devices", params: { native_push_device: { token: token } }, headers: headers, as: :json
  end

  def send_test(token = IOS_TOKEN, headers: {})
    post "/api/v1/native_push_devices/test", params: { native_push_device: { token: token } }, headers: headers, as: :json
  end

  test "requires login" do
    get "/api/v1/native_push/platforms", as: :json
    assert_response :unauthorized
    register
    assert_response :unauthorized
    unregister
    assert_response :unauthorized
    send_test
    assert_response :unauthorized
    assert_equal 0, NativePushDevice.count
  end

  test "bot tokens get a 403 on every native push endpoint" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Native bot")
    bot.save!
    headers = { "Authorization" => "Bearer #{bot.token}" }

    get "/api/v1/native_push/platforms", headers: headers, as: :json
    assert_response :forbidden
    register(headers: headers)
    assert_response :forbidden
    unregister(headers: headers)
    assert_response :forbidden
    send_test(headers: headers)
    assert_response :forbidden
  end

  test "platforms lists only those with keys" do
    log_in_as @user

    get "/api/v1/native_push/platforms", as: :json
    assert_response :success
    assert_equal({ "platforms" => [] }, response.parsed_body)

    capture_native_pushes(platforms: %w[android]) do
      get "/api/v1/native_push/platforms", as: :json
      assert_equal({ "platforms" => [ "android" ] }, response.parsed_body)
    end
  end

  test "register stores the token for the current user and session" do
    log_in_as @user
    register(platform: "android", token: ANDROID_TOKEN)
    assert_response :created

    device = NativePushDevice.find_by!(token: ANDROID_TOKEN)
    assert_equal({ "id" => device.id, "platform" => "android" }, response.parsed_body["native_push_device"])
    assert_equal @user, device.user
    assert_equal @user.sessions.sole, device.session
    assert_equal "Mozilla/5.0 ParlettoApp/0.1", device.user_agent
  end

  test "an app with notification actions says so, and registering again without it turns them off" do
    log_in_as @user
    register(platform: "android", token: ANDROID_TOKEN, actions: true)
    assert_response :created
    assert NativePushDevice.find_by!(token: ANDROID_TOKEN).actions?

    # An older build on the same token (a downgrade) gets FCM's own notifications again
    register(platform: "android", token: ANDROID_TOKEN)
    assert_not NativePushDevice.find_by!(token: ANDROID_TOKEN).actions?
  end

  test "a token registered again, by somebody else, moves to them and their session" do
    log_in_as @other
    register
    delete "/logout"
    NativePushDevice.create!(user: @other, platform: "ios", token: IOS_TOKEN)

    log_in_as @user
    register
    assert_response :created
    device = NativePushDevice.sole
    assert_equal @user, device.user
    assert_equal @user.sessions.sole, device.session
  end

  test "a bad platform or token is refused" do
    log_in_as @user
    register(platform: "windows")
    assert_response :unprocessable_entity
    register(token: "")
    assert_response :unprocessable_entity
    register(token: "has spaces/and slashes")
    assert_response :unprocessable_entity
    register(token: "a" * 513)
    assert_response :unprocessable_entity
    post "/api/v1/native_push_devices", params: {}, as: :json
    assert_response :bad_request
    assert_equal 0, NativePushDevice.count
  end

  test "unregister removes the current user's token only" do
    log_in_as @user
    register
    theirs = NativePushDevice.create!(user: @other, platform: "android", token: ANDROID_TOKEN)

    unregister(ANDROID_TOKEN)
    assert_response :success
    assert NativePushDevice.exists?(theirs.id)

    unregister
    assert_response :success
    assert_not NativePushDevice.exists?(token: IOS_TOKEN)

    unregister
    assert_response :success
  end

  test "logout, signing out a session and session expiry remove its devices" do
    phone = @user.sessions.create!(user_agent: "Phone", ip_address: "10.0.0.2", last_seen_at: 1.hour.ago)
    old = @user.sessions.create!(user_agent: "Old", ip_address: "10.0.0.9", last_seen_at: 31.days.ago)
    on_phone = register_native_device(@user, session: phone)
    on_old = register_native_device(@user, session: old)
    orphan = NativePushDevice.create!(user: @user, platform: "ios", token: "b" * 64)

    log_in_as @user
    register
    delete "/api/v1/sessions/#{phone.id}", as: :json
    assert_response :success
    assert_not NativePushDevice.exists?(on_phone.id)

    Session.cleanup_expired
    assert_not NativePushDevice.exists?(on_old.id)
    assert_not NativePushDevice.exists?(orphan.id)
    assert NativePushDevice.exists?(token: IOS_TOKEN)

    delete "/logout"
    assert_not NativePushDevice.exists?(token: IOS_TOKEN)
  end

  test "deleting the account removes its devices" do
    device = register_native_device(@other)

    @other.anonymize!

    assert_not NativePushDevice.exists?(device.id)
  end

  test "send_test pushes once to this device, through its provider" do
    log_in_as @user
    register
    elsewhere = register_native_device(@user)

    requests = capture_native_pushes { send_test }

    assert_response :success
    request = requests.sole
    assert_equal IOS_TOKEN, request.token
    assert_equal "Parletto", request.json.dig("aps", "alert", "title")
    assert_equal "Test notification from Native Push Devices Org", request.json.dig("aps", "alert", "body")
    assert_equal "/user/settings/notifications", request.json["url"]
    assert NativePushDevice.find_by!(token: IOS_TOKEN).last_used_at
    assert_nil elsewhere.reload.last_used_at
  end

  test "send_test: a token the provider dropped is deleted, a refusal is a 502, no keys a 503" do
    log_in_as @user
    register

    capture_native_pushes(status: 500) { send_test }
    assert_response :bad_gateway
    assert_equal "The push service refused the notification (500).", response.parsed_body["error"]

    capture_native_pushes(status: nil) { send_test }
    assert_response :bad_gateway
    assert_equal "The push service couldn't be reached.", response.parsed_body["error"]

    send_test
    assert_response :service_unavailable

    capture_native_pushes(status: [ 410, { reason: "Unregistered" }.to_json ]) { send_test }
    assert_response :gone
    assert_not NativePushDevice.exists?(token: IOS_TOKEN)
  end

  test "send_test to another user's token, or another session's, is a 404 and sends nothing" do
    NativePushDevice.create!(user: @other, platform: "ios", token: IOS_TOKEN)
    mine_elsewhere = register_native_device(@user)
    log_in_as @user

    requests = capture_native_pushes do
      send_test
      assert_response :not_found
      send_test(mine_elsewhere.token)
      assert_response :not_found
    end
    assert_empty requests
  end
end
