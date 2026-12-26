# Web Push without a network: SafeHttpFetcher.post is stubbed to
# record each push and answer with a canned status, and a subscription's key
# pair is kept so the test can decrypt what was sent to it, as the browser
# would.
module WebPushTestHelper
  Push = Data.define(:url, :body, :content_type, :headers)

  # Runs the block with pushes recorded instead of sent; returns them
  def capture_pushes(status: 201, &block)
    pushes = []
    responder = ->(url, body:, content_type:, headers: {}) do
      pushes << Push.new(url: url, body: body, content_type: content_type, headers: headers)
      code = status.respond_to?(:call) ? status.call(url) : status
      SafeHttpFetcher::Response.new(url: url, status: code, content_type: "text/plain", body: "")
    end
    SafeHttpFetcher.stub(:post, responder, &block)
    pushes
  end

  # Runs the block with Rails.logger writing to a string; returns the
  # WebPushJob summary lines it logged ("WebPushJob: message ...")
  def capture_push_summaries
    original = Rails.logger
    io = StringIO.new
    Rails.logger = ActiveSupport::Logger.new(io).tap { |logger| logger.level = Logger::INFO }
    yield
    io.string.lines.map(&:chomp).grep(/\AWebPushJob: message /)
  ensure
    Rails.logger = original
  end

  # A subscription with a real P-256 key pair and auth secret, made in a
  # session of its own that is signed in, as from Settings → Notifications
  def subscribe_device(user, endpoint: "https://push.example.com/send/#{SecureRandom.hex(8)}",
    session: user.sessions.create!(user_agent: "Push device", ip_address: "127.0.0.1", last_seen_at: Time.current))
    key = OpenSSL::PKey::EC.generate("prime256v1")
    auth = SecureRandom.random_bytes(16)
    subscription = PushSubscription.create!(user: user, session: session, endpoint: endpoint,
      p256dh: Base64.urlsafe_encode64(key.public_key.to_octet_string(:uncompressed), padding: false),
      auth: Base64.urlsafe_encode64(auth, padding: false))
    device_keys[subscription.endpoint] = [ key, auth ]
    subscription
  end

  # The JSON a push carried, decrypted with its device's keys
  def push_payload(push)
    key, auth = device_keys.fetch(push.url)
    JSON.parse(decrypt_push(push.body, key, auth))
  end

  # RFC 8291 from the browser's side
  def decrypt_push(body, key, auth)
    body = body.b
    salt = body[0, 16]
    id_length = body[20].ord
    server_public = body[21, id_length]
    record = body[(21 + id_length)..]

    group = OpenSSL::PKey::EC::Group.new("prime256v1")
    shared = key.dh_compute_key(OpenSSL::PKey::EC::Point.new(group, server_public))
    client_public = key.public_key.to_octet_string(:uncompressed)
    ikm = OpenSSL::KDF.hkdf(shared, salt: auth, info: "WebPush: info\0".b + client_public + server_public, length: 32, hash: "SHA256")
    cipher = OpenSSL::Cipher.new("aes-128-gcm").decrypt
    cipher.key = OpenSSL::KDF.hkdf(ikm, salt: salt, info: "Content-Encoding: aes128gcm\0".b, length: 16, hash: "SHA256")
    cipher.iv = OpenSSL::KDF.hkdf(ikm, salt: salt, info: "Content-Encoding: nonce\0".b, length: 12, hash: "SHA256")
    cipher.auth_tag = record[-16..]
    plaintext = cipher.update(record[0...-16]) + cipher.final
    assert_equal "\x02".b, plaintext[-1], "the only record ends with the last-record delimiter"
    plaintext[0...-1].force_encoding(Encoding::UTF_8)
  end

  private

  def device_keys
    @device_keys ||= {}
  end
end
