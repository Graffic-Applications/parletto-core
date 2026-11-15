# Native push without a network: APNs and FCM are configured with keys made
# for the test, and their connections are replaced by a fake that records
# each request and answers with a canned status. FCM's OAuth token is fixed.
module NativePushTestHelper
  Request = Data.define(:platform, :path, :headers, :body) do
    # The device token: in the path for APNs, in the message for FCM
    def token = platform == "ios" ? path.split("/").last : json.dig("message", "token")
    def json = JSON.parse(body)
  end

  FCM_ACCESS_TOKEN = "fcm-test-access-token".freeze

  class FakeClient
    attr_reader :closed

    def initialize(platform, requests, responder)
      @platform = platform
      @requests = requests
      @responder = responder
    end

    def post(path, headers:, body:)
      request = Request.new(platform: @platform, path: path, headers: headers, body: body)
      @requests << request
      status, response_body = @responder.call(request)
      raise NativePush::Error, "unreachable" if status.nil?

      NativePush::Http2Client::Response.new(status: status, headers: {}, body: response_body.to_s)
    end

    def close
      @closed = true
    end
  end

  def self.apns_key = @apns_key ||= OpenSSL::PKey::EC.generate("prime256v1")
  def self.fcm_key = @fcm_key ||= OpenSSL::PKey::RSA.new(2048)

  def apns_provider
    NativePush::Apns.new(key_id: "KEY1234567", team_id: "TEAM123456", key: NativePushTestHelper.apns_key.to_pem)
  end

  def fcm_service_account(token_uri: "https://oauth2.googleapis.com/token")
    { "type" => "service_account", "project_id" => "parletto-test", "client_email" => "push@parletto-test.iam.gserviceaccount.com",
      "private_key" => NativePushTestHelper.fcm_key.to_pem, "token_uri" => token_uri }
  end

  def fcm_provider
    provider = NativePush::Fcm.new(service_account: fcm_service_account)
    provider.define_singleton_method(:access_token) { |**| FCM_ACCESS_TOKEN }
    provider
  end

  # Runs the block with both providers on and their requests recorded;
  # returns the requests. +status+ is a number, or a callable taking the
  # Request and returning a status or [status, body] (nil: unreachable).
  def capture_native_pushes(status: 200, platforms: %w[ios android])
    requests = []
    responder = ->(request) do
      result = status.respond_to?(:call) ? status.call(request) : status
      result.is_a?(Array) ? result : [ result, "" ]
    end
    platforms.each do |platform|
      provider = platform == "ios" ? apns_provider : fcm_provider
      provider.define_singleton_method(:connect) { FakeClient.new(platform, requests, responder) }
      NativePush.provider!(platform, provider)
    end
    yield
    requests
  ensure
    NativePush.reset!
  end

  # A device registered from the app in a signed-in session of its own
  def register_native_device(user, platform: "ios", token: platform == "ios" ? SecureRandom.hex(32) : "fcm:#{SecureRandom.hex(70)}",
    session: user.sessions.create!(user_agent: "ParlettoApp/0.1", ip_address: "127.0.0.1", last_seen_at: Time.current))
    NativePushDevice.create!(user: user, session: session, platform: platform, token: token)
  end
end
