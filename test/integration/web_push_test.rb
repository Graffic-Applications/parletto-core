require "test_helper"
require "minitest/mock"
require "test_helpers/web_push_test_helper"

class WebPushTest < ActionDispatch::IntegrationTest
  include WebPushTestHelper

  # RFC 8291, Appendix A
  RFC_PLAINTEXT = "When I grow up, I want to be a watermelon".freeze
  RFC_SERVER_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw".freeze
  RFC_CLIENT_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4".freeze
  RFC_AUTH = "BTBZMqHH6r4Tts7J_aSIgg".freeze
  RFC_SALT = "DGv6ra1nlYgDCS1FRnbzlw".freeze
  RFC_BODY = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN".freeze

  setup do
    @created_objects = []
    @user = create_user("web-push-service@example.com", "Web Push Service")
  end

  test "encrypts the RFC 8291 example to its exact body" do
    server_key = WebPushKeys.send(:build, OpenSSL::BN.new(decode(RFC_SERVER_PRIVATE), 2))

    body = WebPush.encrypt(RFC_PLAINTEXT, p256dh: RFC_CLIENT_PUBLIC, auth: RFC_AUTH,
      server_key: server_key, salt: decode(RFC_SALT))

    assert_equal RFC_BODY, Base64.urlsafe_encode64(body, padding: false)
  end

  test "a fresh key and salt each time, which the browser decrypts" do
    subscription = subscribe_device(@user)

    pushes = capture_pushes do
      2.times { assert_equal :delivered, WebPush.deliver(subscription, { title: "Hi", body: "Ünïcode ✓" }) }
    end

    assert_equal 2, pushes.size
    assert_not_equal pushes.first.body[0, 16], pushes.last.body[0, 16]
    assert_equal({ "title" => "Hi", "body" => "Ünïcode ✓" }, push_payload(pushes.first))
  end

  test "sends the Web Push headers with a VAPID JWT for the endpoint's origin" do
    subscription = subscribe_device(@user, endpoint: "https://fcm.googleapis.com/fcm/send/abc")

    push = capture_pushes { WebPush.deliver(subscription, { title: "Hi" }) }.sole

    assert_equal "https://fcm.googleapis.com/fcm/send/abc", push.url
    assert_equal "application/octet-stream", push.content_type
    assert_equal "aes128gcm", push.headers["Content-Encoding"]
    assert_equal WebPush::TTL.to_s, push.headers["TTL"]

    match = push.headers["Authorization"].match(/\Avapid t=(?<jwt>[^,]+), k=(?<key>.+)\z/)
    assert match
    assert_equal WebPushKeys.public_key, match[:key]

    header, claims, signature = match[:jwt].split(".")
    assert_equal({ "typ" => "JWT", "alg" => "ES256" }, JSON.parse(decode(header)))
    claims_json = JSON.parse(decode(claims))
    assert_equal "https://fcm.googleapis.com", claims_json["aud"]
    assert_in_delta (Time.current + 12.hours).to_i, claims_json["exp"], 5
    assert_equal "mailto:#{SmtpSettings::DEFAULT_FROM}", claims_json["sub"]

    raw = decode(signature)
    assert_equal 64, raw.bytesize
    der = OpenSSL::ASN1::Sequence([ raw[0, 32], raw[32, 32] ].map { |half| OpenSSL::ASN1::Integer(OpenSSL::BN.new(half, 2)) }).to_der
    assert WebPushKeys.key.verify("SHA256", der, "#{header}.#{claims}")
  end

  test "404 and 410 mean the subscription is gone" do
    subscription = subscribe_device(@user)

    [ 404, 410 ].each do |status|
      capture_pushes(status: status) { assert_equal :gone, WebPush.deliver(subscription, { title: "Hi" }) }
    end
  end

  test "any other failure raises WebPush::Error" do
    subscription = subscribe_device(@user)

    capture_pushes(status: 500) do
      assert_raises(WebPush::Error) { WebPush.deliver(subscription, { title: "Hi" }) }
    end
  end

  test "an endpoint inside the network is refused" do
    subscription = subscribe_device(@user, endpoint: "https://127.0.0.1/push")

    error = assert_raises(WebPush::Error) { WebPush.deliver(subscription, { title: "Hi" }) }
    assert_match "non-public", error.message
  end

  private

  def decode(value)
    Base64.urlsafe_decode64(value)
  end
end
