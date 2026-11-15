require "test_helper"
require "test_helpers/native_push_test_helper"
require "puma"

# NativePush::Fcm against a fake Google: one local Rack server stands in for
# both the OAuth token endpoint (the service account's token_uri) and the FCM
# HTTP v1 API. The JWT assertion is checked against the service account's
# key, as Google would.
class NativePushFcmTest < ActiveSupport::TestCase
  include NativePushTestHelper

  setup do
    @requests = []
    @token_requests = 0
    @send_status = 200
    @send_body = { name: "projects/parletto-test/messages/1" }.to_json
    test = self
    app = ->(env) { test.send(:fake_google, Rack::Request.new(env)) }
    @server = Puma::Server.new(app, nil, min_threads: 0, max_threads: 4)
    port = @server.add_tcp_listener("127.0.0.1", 0).addr[1]
    @server.run
    @base = "http://127.0.0.1:#{port}"
  end

  teardown do
    @server.stop(true)
  end

  test "exchanges a signed assertion for an access token, then sends the message with it" do
    fcm = provider
    client = fcm.connect
    payload = { title: "launch", body: "Pat: hi", tag: "thread-3", url: "/organizations/1/channels/7/threads/3?message=9", badge: 2 }

    assert_equal :delivered, fcm.deliver(client, "fcm-token-1", payload)
    assert_equal :delivered, fcm.deliver(client, "fcm-token-2", payload)
    client.close

    assert_equal 1, @token_requests, "the access token is reused"
    first = @requests.first
    assert_equal "/v1/projects/parletto-test/messages:send", first[:path]
    assert_equal "Bearer access-1", first[:authorization]
    assert_equal({
      "token" => "fcm-token-1",
      "notification" => { "title" => "launch", "body" => "Pat: hi" },
      "data" => { "url" => payload[:url], "tag" => "thread-3" },
      "android" => { "priority" => "HIGH", "ttl" => "86400s",
        "notification" => { "channel_id" => "messages", "tag" => "thread-3", "notification_count" => 2 } }
    }, first[:json]["message"])
    assert_equal "fcm-token-2", @requests.second[:json].dig("message", "token")
  end

  test "an access token is fetched again when it nears expiry or is refused" do
    fcm = provider
    assert_equal "access-1", fcm.access_token

    travel 54.minutes do
      assert_equal "access-1", fcm.access_token
    end
    travel 56.minutes do
      assert_equal "access-2", fcm.access_token
    end

    @send_status = 401
    @send_body = { error: { status: "UNAUTHENTICATED" } }.to_json
    assert_raises(NativePush::Error) { fcm.deliver(fcm.connect, "fcm-token", {}) }
    assert_equal "access-3", fcm.access_token
  end

  test "UNREGISTERED, SENDER_ID_MISMATCH and an invalid token are gone; other errors raise" do
    fcm = provider
    client = fcm.connect

    respond 404, "NOT_FOUND", details: [ { "@type" => "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode: "UNREGISTERED" } ]
    assert_equal :gone, fcm.deliver(client, "t", {})
    respond 403, "PERMISSION_DENIED", details: [ { errorCode: "SENDER_ID_MISMATCH" } ]
    assert_equal :gone, fcm.deliver(client, "t", {})
    respond 400, "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token"
    assert_equal :gone, fcm.deliver(client, "t", {})

    # A bad message, or a wrong project, must not delete the device
    respond 400, "INVALID_ARGUMENT", message: "Invalid value at 'message.android.ttl'"
    assert_equal 400, assert_raises(NativePush::Error) { fcm.deliver(client, "t", {}) }.status
    respond 404, "NOT_FOUND", message: "Requested entity was not found."
    assert_equal 404, assert_raises(NativePush::Error) { fcm.deliver(client, "t", {}) }.status
    respond 503, "UNAVAILABLE"
    assert_equal 503, assert_raises(NativePush::Error) { fcm.deliver(client, "t", {}) }.status
  ensure
    client&.close
  end

  test "a refused access token request is an error" do
    @token_status = 400

    assert_raises(NativePush::Error) { provider.access_token }
  end

  test "an unreachable FCM is a NativePush::Error without a status" do
    fcm = NativePush::Fcm.new(service_account: fcm_service_account(token_uri: "#{@base}/token"), endpoint: "http://127.0.0.1:9")
    fcm.define_singleton_method(:access_token) { |**| "x" }

    assert_nil assert_raises(NativePush::Error) { fcm.deliver(fcm.connect, "t", {}) }.status
  end

  test "configured only with a service account from ENV" do
    json = fcm_service_account.to_json

    assert_not NativePush::Fcm.from_env({}).configured?
    assert_not NativePush::Fcm.from_env("FCM_SERVICE_ACCOUNT" => "{not json").configured?
    assert_not NativePush::Fcm.from_env("FCM_SERVICE_ACCOUNT" => fcm_service_account.except("private_key").to_json).configured?
    assert_not NativePush::Fcm.from_env("FCM_SERVICE_ACCOUNT_PATH" => "/nonexistent.json").configured?
    assert NativePush::Fcm.from_env("FCM_SERVICE_ACCOUNT" => json).configured?

    Tempfile.create([ "service-account", ".json" ]) do |file|
      file.write(json)
      file.flush
      assert NativePush::Fcm.from_env("FCM_SERVICE_ACCOUNT_PATH" => file.path).configured?
    end
  end

  private

  def provider
    NativePush::Fcm.new(service_account: fcm_service_account(token_uri: "#{@base}/token"), endpoint: @base)
  end

  def respond(status, code, message: nil, details: nil)
    @send_status = status
    @send_body = { error: { code: status, status: code, message: message, details: details }.compact }.to_json
  end

  def fake_google(request)
    if request.path == "/token"
      return [ @token_status, { "content-type" => "application/json" }, [ '{"error":"invalid_grant"}' ] ] if @token_status

      assert_equal "urn:ietf:params:oauth:grant-type:jwt-bearer", request.POST["grant_type"]
      claims = verify_rs256(request.POST["assertion"])
      assert_equal "push@parletto-test.iam.gserviceaccount.com", claims["iss"]
      assert_equal NativePush::Fcm::SCOPE, claims["scope"]
      assert_equal "#{@base}/token", claims["aud"]
      assert_equal 3600, claims["exp"] - claims["iat"]
      @token_requests += 1
      [ 200, { "content-type" => "application/json" }, [ { access_token: "access-#{@token_requests}", expires_in: 3599, token_type: "Bearer" }.to_json ] ]
    else
      @requests << { path: request.path, authorization: request.get_header("HTTP_AUTHORIZATION"), json: JSON.parse(request.body.read) }
      [ @send_status, { "content-type" => "application/json" }, [ @send_body ] ]
    end
  end

  def verify_rs256(jwt)
    header, claims, signature = jwt.split(".")
    key = OpenSSL::PKey::RSA.new(NativePushTestHelper.fcm_key.public_to_pem)
    assert key.verify("SHA256", Base64.urlsafe_decode64(signature), "#{header}.#{claims}"), "the assertion is signed by the service account"
    assert_equal({ "alg" => "RS256", "typ" => "JWT" }, JSON.parse(Base64.urlsafe_decode64(header)))
    JSON.parse(Base64.urlsafe_decode64(claims))
  end
end
