require "test_helper"
require "test_helpers/native_push_test_helper"

# NativePush::Apns and its HTTP/2 client against a local APNs stand-in: TLS
# with ALPN h2 and a certificate made for the test, served by the http-2
# gem's server side. The request is checked as Apple would: the path, the
# headers and a provider token signed by the .p8 key.
class NativePushApnsTest < ActiveSupport::TestCase
  include NativePushTestHelper

  ServerRequest = Data.define(:headers, :body)

  setup do
    @requests = Queue.new
    @responses = Hash.new { [ 200, "" ] }
    @connections = 0
    start_server
  end

  teardown do
    @server_thread&.kill
    @tcp&.close
  end

  test "sends the alert over HTTP/2 with an ES256 provider token, on one connection" do
    apns = provider
    client = apns.connect
    payload = { title: "launch", body: "Pat: hi", tag: "channel-7", url: "/organizations/1/channels/7?message=9", badge: 3 }

    assert_equal :delivered, apns.deliver(client, "a1b2c3", payload)
    assert_equal :delivered, apns.deliver(client, "d4e5f6", payload)
    client.close

    first = @requests.pop
    second = @requests.pop
    assert_equal 1, @connections
    assert_equal "POST", first.headers[":method"]
    assert_equal "/3/device/a1b2c3", first.headers[":path"]
    assert_equal "/3/device/d4e5f6", second.headers[":path"]
    assert_equal "com.parletto.app", first.headers["apns-topic"]
    assert_equal "alert", first.headers["apns-push-type"]
    assert_equal "10", first.headers["apns-priority"]
    assert_equal "channel-7", first.headers["apns-collapse-id"]
    assert_in_delta Time.current.to_i + NativePush::TTL, first.headers["apns-expiration"].to_i, 5
    assert_equal({ "aps" => { "alert" => { "title" => "launch", "body" => "Pat: hi" }, "sound" => "default",
      "thread-id" => "channel-7", "badge" => 3 }, "url" => payload[:url], "tag" => "channel-7" }, JSON.parse(first.body))

    header, claims = verify_es256(first.headers["authorization"].delete_prefix("bearer "))
    assert_equal({ "alg" => "ES256", "kid" => "KEY1234567" }, header)
    assert_equal "TEAM123456", claims["iss"]
    assert_in_delta Time.current.to_i, claims["iat"], 5
    assert_equal first.headers["authorization"], second.headers["authorization"], "the provider token is reused"
  end

  test "410 and a bad token are gone; anything else raises with the status" do
    @responses["gone"] = [ 410, { reason: "Unregistered" }.to_json ]
    @responses["bad"] = [ 400, { reason: "BadDeviceToken" }.to_json ]
    @responses["topic"] = [ 400, { reason: "DeviceTokenNotForTopic" }.to_json ]
    @responses["big"] = [ 413, { reason: "PayloadTooLarge" }.to_json ]
    apns = provider
    client = apns.connect

    assert_equal :gone, apns.deliver(client, "gone", {})
    assert_equal :gone, apns.deliver(client, "bad", {})
    assert_equal :gone, apns.deliver(client, "topic", {})
    error = assert_raises(NativePush::Error) { apns.deliver(client, "big", {}) }
    assert_equal 413, error.status
  ensure
    client&.close
  end

  test "a refused provider token is made again for the next push" do
    @responses["expired"] = [ 403, { reason: "ExpiredProviderToken" }.to_json ]
    apns = provider
    client = apns.connect
    before = apns.provider_token

    assert_raises(NativePush::Error) { apns.deliver(client, "expired", {}) }
    travel 1.second do
      assert_not_equal before, apns.provider_token
    end
  ensure
    client&.close
  end

  test "the provider token is renewed after 50 minutes, not before" do
    apns = provider
    token = apns.provider_token

    travel 49.minutes do
      assert_equal token, apns.provider_token
    end
    travel 51.minutes do
      assert_not_equal token, apns.provider_token
    end
  end

  test "an unreachable server is a NativePush::Error without a status" do
    port = @tcp.addr[1]
    @server_thread.kill
    @tcp.close
    apns = provider(port: port)

    error = assert_raises(NativePush::Error) { apns.deliver(apns.connect, "a1b2c3", {}) }
    assert_nil error.status
  end

  test "a server with a certificate the client doesn't trust is refused" do
    apns = provider(cert_store: OpenSSL::X509::Store.new)

    assert_raises(NativePush::Error) { apns.deliver(apns.connect, "a1b2c3", {}) }
  end

  test "configured only with key ID, team ID and a key from ENV" do
    pem = NativePushTestHelper.apns_key.to_pem
    full = { "APNS_KEY_ID" => "K", "APNS_TEAM_ID" => "T", "APNS_KEY" => pem }

    assert_not NativePush::Apns.from_env({}).configured?
    assert_not NativePush::Apns.from_env(full.except("APNS_TEAM_ID")).configured?
    assert_not NativePush::Apns.from_env(full.merge("APNS_KEY" => "not a key")).configured?
    assert NativePush::Apns.from_env(full).configured?
    # A .p8 pasted into one line of an env file
    assert NativePush::Apns.from_env(full.merge("APNS_KEY" => pem.gsub("\n", "\\n"))).configured?
    assert_not NativePush::Apns.from_env(full.except("APNS_KEY").merge("APNS_KEY_PATH" => "/nonexistent.p8")).configured?

    sandbox = NativePush::Apns.from_env(full.merge("APNS_ENVIRONMENT" => "sandbox", "APNS_TOPIC" => "org.example.chat"))
    assert_equal "api.sandbox.push.apple.com", sandbox.host
    assert_equal "org.example.chat", sandbox.topic
    assert_equal "api.push.apple.com", NativePush::Apns.from_env(full).host
  end

  private

  def provider(port: @tcp.addr[1], cert_store: @cert_store)
    NativePush::Apns.new(key_id: "KEY1234567", team_id: "TEAM123456", key: NativePushTestHelper.apns_key.to_pem,
      host: "127.0.0.1", port: port, cert_store: cert_store)
  end

  def verify_es256(jwt)
    header, claims, signature = jwt.split(".")
    raw = Base64.urlsafe_decode64(signature)
    der = OpenSSL::ASN1::Sequence.new([ raw[0, 32], raw[32, 32] ].map { |half| OpenSSL::ASN1::Integer.new(OpenSSL::BN.new(half, 2)) }).to_der
    public_key = OpenSSL::PKey::EC.new(NativePushTestHelper.apns_key.public_to_pem)
    assert public_key.verify("SHA256", der, "#{header}.#{claims}"), "the provider token is signed by the .p8 key"
    [ header, claims ].map { |part| JSON.parse(Base64.urlsafe_decode64(part)) }
  end

  def start_server
    key = OpenSSL::PKey::EC.generate("prime256v1")
    cert = OpenSSL::X509::Certificate.new
    cert.version = 2
    cert.serial = 1
    cert.subject = cert.issuer = OpenSSL::X509::Name.parse("/CN=127.0.0.1")
    cert.public_key = key
    cert.not_before = 1.hour.ago
    cert.not_after = 1.hour.from_now
    extensions = OpenSSL::X509::ExtensionFactory.new(cert, cert)
    cert.add_extension(extensions.create_extension("subjectAltName", "IP:127.0.0.1"))
    cert.add_extension(extensions.create_extension("basicConstraints", "CA:TRUE", true))
    cert.sign(key, "SHA256")
    @cert_store = OpenSSL::X509::Store.new.tap { |store| store.add_cert(cert) }

    context = OpenSSL::SSL::SSLContext.new
    context.cert = cert
    context.key = key
    context.alpn_select_cb = ->(protocols) { protocols.include?("h2") ? "h2" : nil }
    @tcp = TCPServer.new("127.0.0.1", 0)
    @server_thread = Thread.new do
      loop do
        socket = OpenSSL::SSL::SSLSocket.new(@tcp.accept, context)
        socket.sync_close = true
        begin
          socket.accept
        rescue OpenSSL::SSL::SSLError
          socket.close
          next
        end
        @connections += 1
        serve(socket)
      end
    end
  end

  def serve(socket)
    connection = HTTP2::Server.new
    connection.on(:frame) { |bytes| socket.write(bytes) }
    connection.on(:stream) do |stream|
      headers = {}
      body = +""
      stream.on(:headers) { |pairs| pairs.each { |name, value| headers[name] = value } }
      stream.on(:data) { |chunk| body << chunk }
      stream.on(:half_close) do
        @requests << ServerRequest.new(headers: headers, body: body)
        status, response = @responses[headers[":path"].split("/").last]
        stream.headers({ ":status" => status.to_s, "content-type" => "application/json" }, end_stream: response.empty?)
        stream.data(response) unless response.empty?
      end
    end
    while (data = socket.readpartial(16_384))
      connection << data
    end
  rescue EOFError, IOError, SystemCallError, OpenSSL::SSL::SSLError
    socket.close
  end
end
