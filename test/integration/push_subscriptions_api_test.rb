require "test_helper"
require "open3"

# PCORE-285: a browser subscribes to Web Push from Settings → Notifications.
# /api/v1/push/vapid_public_key is the key it subscribes with, and
# /api/v1/push_subscriptions stores or removes its subscription by endpoint.
# Signing out the session it was made in removes it too. Nothing is sent yet.
class PushSubscriptionsApiTest < ActionDispatch::IntegrationTest
  ENDPOINT = "https://fcm.googleapis.com/fcm/send/device-one".freeze

  def setup
    @created_objects = []
    @user = create_user("push-me@example.com", "Push Me")
    @other = create_user("push-other@example.com", "Push Other")
    @organization = create_organization("Push Subscriptions Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
  end

  def teardown
    WebPushKeys.reset!
  end

  def subscribe(endpoint: ENDPOINT, p256dh: "BNcR-p256dh", auth: "auth-secret", headers: {})
    post "/api/v1/push_subscriptions",
      params: { push_subscription: { endpoint: endpoint, expirationTime: nil, keys: { p256dh: p256dh, auth: auth } } },
      headers: { "User-Agent" => "Firefox on test" }.merge(headers), as: :json
  end

  def unsubscribe(endpoint = ENDPOINT, headers: {})
    delete "/api/v1/push_subscriptions", params: { push_subscription: { endpoint: endpoint } }, headers: headers, as: :json
  end

  test "requires login" do
    get "/api/v1/push/vapid_public_key", as: :json
    assert_response :unauthorized
    subscribe
    assert_response :unauthorized
    unsubscribe
    assert_response :unauthorized
    assert_equal 0, PushSubscription.count
  end

  test "vapid public key is the uncompressed P-256 point, base64url" do
    log_in_as @user
    get "/api/v1/push/vapid_public_key", as: :json
    assert_response :success
    key = response.parsed_body["vapid_public_key"]
    assert_equal WebPushKeys.public_key, key
    assert_no_match(/[+\/=]/, key)
    raw = Base64.urlsafe_decode64(key)
    assert_equal 65, raw.bytesize
    assert_equal "\x04".b, raw[0]
  end

  test "subscribe stores the device for the current user and session" do
    log_in_as @user
    subscribe
    assert_response :created

    subscription = PushSubscription.find_by!(endpoint: ENDPOINT)
    assert_equal response.parsed_body.dig("push_subscription", "id"), subscription.id
    assert_equal @user, subscription.user
    assert_equal @user.sessions.sole, subscription.session
    assert_equal "BNcR-p256dh", subscription.p256dh
    assert_equal "auth-secret", subscription.auth
    assert_equal "Firefox on test", subscription.user_agent
    assert_nil subscription.last_used_at
  end

  test "subscribing the same endpoint again updates it in place" do
    log_in_as @user
    subscribe
    subscribe(p256dh: "new-p256dh", auth: "new-auth")
    assert_response :created

    subscription = PushSubscription.sole
    assert_equal "new-p256dh", subscription.p256dh
    assert_equal "new-auth", subscription.auth
  end

  test "an endpoint subscribed by somebody else is reassigned to the current user" do
    PushSubscription.create!(user: @other, endpoint: ENDPOINT, p256dh: "theirs", auth: "theirs")

    log_in_as @user
    subscribe
    assert_response :created

    subscription = PushSubscription.sole
    assert_equal @user, subscription.user
    assert_equal @user.sessions.sole, subscription.session
    assert_equal "BNcR-p256dh", subscription.p256dh
    assert_empty @other.push_subscriptions
  end

  test "a bad subscription is refused" do
    log_in_as @user
    subscribe(endpoint: "http://insecure.example.com/push")
    assert_response :unprocessable_entity
    subscribe(p256dh: "")
    assert_response :unprocessable_entity
    post "/api/v1/push_subscriptions", params: {}, as: :json
    assert_response :bad_request
    assert_equal 0, PushSubscription.count
  end

  test "unsubscribe removes the current user's subscription by endpoint only" do
    log_in_as @user
    subscribe
    theirs = PushSubscription.create!(user: @other, endpoint: "https://push.example.com/theirs", p256dh: "k", auth: "a")

    unsubscribe("https://push.example.com/theirs")
    assert_response :success
    assert PushSubscription.exists?(theirs.id)

    unsubscribe
    assert_response :success
    assert_not PushSubscription.exists?(endpoint: ENDPOINT)

    # Already gone: still fine, the browser has unsubscribed either way
    unsubscribe
    assert_response :success
  end

  test "bot tokens get a 403 on every push endpoint" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Push bot")
    bot.save!
    headers = { "Authorization" => "Bearer #{bot.token}" }

    get "/api/v1/push/vapid_public_key", headers: headers, as: :json
    assert_response :forbidden
    subscribe(headers: headers)
    assert_response :forbidden
    unsubscribe(headers: headers)
    assert_response :forbidden
    assert_equal 0, PushSubscription.count
  end

  test "logout removes this device's subscription and leaves the others" do
    log_in_as @user
    subscribe
    elsewhere = PushSubscription.create!(user: @user, endpoint: "https://push.example.com/laptop", p256dh: "k", auth: "a")

    delete "/logout"
    assert_not PushSubscription.exists?(endpoint: ENDPOINT)
    assert PushSubscription.exists?(elsewhere.id)
  end

  test "signing out another session removes that session's subscription" do
    phone = @user.sessions.create!(user_agent: "Phone", ip_address: "10.0.0.2", last_seen_at: 1.hour.ago)
    tablet = @user.sessions.create!(user_agent: "Tablet", ip_address: "10.0.0.3", last_seen_at: 1.hour.ago)
    on_phone = PushSubscription.create!(user: @user, session: phone, endpoint: "https://push.example.com/phone", p256dh: "k", auth: "a")
    on_tablet = PushSubscription.create!(user: @user, session: tablet, endpoint: "https://push.example.com/tablet", p256dh: "k", auth: "a")

    log_in_as @user
    subscribe

    delete "/api/v1/sessions/#{phone.id}", as: :json
    assert_response :success
    assert_not PushSubscription.exists?(on_phone.id)
    assert PushSubscription.exists?(on_tablet.id)

    delete "/api/v1/sessions", as: :json
    assert_response :success
    assert_not PushSubscription.exists?(on_tablet.id)
    assert PushSubscription.exists?(endpoint: ENDPOINT)
  end

  test "expired session cleanup unsubscribes the device too (PCORE-299)" do
    old = @user.sessions.create!(user_agent: "Old", ip_address: "10.0.0.9", last_seen_at: 31.days.ago)
    subscription = PushSubscription.create!(user: @user, session: old, endpoint: ENDPOINT, p256dh: "k", auth: "a")

    Session.cleanup_expired
    assert_not PushSubscription.exists?(subscription.id)
  end

  test "the derived VAPID key matches its private key and is stable across boots" do
    key = WebPushKeys.key
    assert key.private?
    digest = OpenSSL::Digest.new("SHA256")
    assert key.verify(digest, key.sign(digest, "vapid"), "vapid")
    assert_equal key.public_key.to_octet_string(:uncompressed), Base64.urlsafe_decode64(WebPushKeys.public_key)

    in_process = WebPushKeys.public_key
    WebPushKeys.reset!
    assert_equal in_process, WebPushKeys.public_key

    output, status = Open3.capture2e({ "RAILS_ENV" => "test" }, Rails.root.join("bin/rails").to_s, "runner",
      "print 'VAPID=' + WebPushKeys.public_key", chdir: Rails.root.to_s)
    assert status.success?, output
    assert_equal in_process, output[/VAPID=(\S+)/, 1]
  end

  test "VAPID keys from the credentials win over the derived key" do
    pair = OpenSSL::PKey::EC.generate("prime256v1")
    public_key = Base64.urlsafe_encode64(pair.public_key.to_octet_string(:uncompressed), padding: false)
    private_key = Base64.urlsafe_encode64(pair.private_key.to_s(2), padding: false)
    credentials = { web_push: { vapid_public_key: public_key, vapid_private_key: private_key } }
    dig = ->(*keys) { credentials.dig(*keys) }

    Rails.application.credentials.stub(:dig, dig) do
      WebPushKeys.reset!
      assert_equal public_key, WebPushKeys.public_key
      assert_equal pair.private_key, WebPushKeys.key.private_key
    end
  end
end
