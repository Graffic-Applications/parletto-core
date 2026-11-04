# Sends one Web Push message to one PushSubscription (PCORE-286), with plain
# OpenSSL rather than the web-push gem (see WebPushKeys):
#
# - the payload is encrypted for the browser with aes128gcm (RFC 8291 on
#   RFC 8188): an ECDH secret between a fresh key pair and the
#   subscription's p256dh key, mixed with its auth secret, gives the content
#   key and nonce
# - the request is signed with a VAPID JWT (RFC 8292, ES256) by
#   WebPushKeys.key, the key the browser subscribed with
#
# The POST goes through SafeHttpFetcher, so an endpoint that points inside
# the network is refused like any other server-side request.
module WebPush
  # +status+ is the push service's HTTP status, or nil when it couldn't be
  # reached
  class Error < StandardError
    attr_reader :status

    def initialize(message = nil, status: nil)
      super(message)
      @status = status
    end
  end

  # A day: a phone that is off for longer gets nothing stale
  TTL = 24.hours.to_i
  JWT_LIFETIME = 12.hours
  RECORD_SIZE = 4096
  # A push service that no longer knows the subscription
  GONE_STATUSES = [ 404, 410 ].freeze

  class << self
    # Returns :delivered, or :gone when the subscription should be deleted.
    # Raises WebPush::Error when the push service refused or couldn't be
    # reached.
    def deliver(subscription, payload)
      body = encrypt(payload.to_json, p256dh: subscription.p256dh, auth: subscription.auth)
      response = SafeHttpFetcher.post(subscription.endpoint,
        body: body,
        content_type: "application/octet-stream",
        headers: {
          "Content-Encoding" => "aes128gcm",
          "TTL" => TTL.to_s,
          "Urgency" => "high",
          "Authorization" => authorization(subscription.endpoint)
        })

      return :delivered if (200..299).cover?(response.status)
      return :gone if GONE_STATUSES.include?(response.status)

      raise Error.new("HTTP #{response.status}", status: response.status)
    rescue SafeHttpFetcher::Error, ArgumentError, OpenSSL::PKey::PKeyError => e
      raise Error, "#{e.class}: #{e.message}"
    end

    # The aes128gcm body: a header (salt, record size, the sender's public
    # key) and a single record. +server_key+ and +salt+ are fixed only by the
    # tests (the RFC 8291 example).
    def encrypt(plaintext, p256dh:, auth:, server_key: nil, salt: nil)
      server_key ||= OpenSSL::PKey::EC.generate(WebPushKeys::CURVE)
      salt ||= SecureRandom.random_bytes(16)
      client_public = decode(p256dh)
      auth_secret = decode(auth)
      server_public = server_key.public_key.to_octet_string(:uncompressed)

      group = OpenSSL::PKey::EC::Group.new(WebPushKeys::CURVE)
      shared = server_key.dh_compute_key(OpenSSL::PKey::EC::Point.new(group, client_public))
      ikm = hkdf(shared, salt: auth_secret, info: "WebPush: info\0".b + client_public + server_public, length: 32)
      key = hkdf(ikm, salt: salt, info: "Content-Encoding: aes128gcm\0", length: 16)
      nonce = hkdf(ikm, salt: salt, info: "Content-Encoding: nonce\0", length: 12)

      cipher = OpenSSL::Cipher.new("aes-128-gcm").encrypt
      cipher.key = key
      cipher.iv = nonce
      # \x02 marks the last (and only) record, with no padding after it
      record = cipher.update(plaintext.b + "\x02".b) + cipher.final + cipher.auth_tag

      salt + [ RECORD_SIZE ].pack("N") + [ server_public.bytesize ].pack("C") + server_public + record
    end

    # "vapid t=<JWT>, k=<public key>" for the endpoint's origin
    def authorization(endpoint, now: Time.current)
      uri = URI.parse(endpoint)
      claims = { aud: "#{uri.scheme}://#{uri.host}", exp: (now + JWT_LIFETIME).to_i, sub: subject }
      "vapid t=#{jwt(claims)}, k=#{WebPushKeys.public_key}"
    end

    private

    def jwt(claims)
      input = [ { typ: "JWT", alg: "ES256" }, claims ].map { |part| encode(part.to_json) }.join(".")
      "#{input}.#{encode(raw_signature(WebPushKeys.key.sign("SHA256", input)))}"
    end

    # ES256 wants r and s as 32 bytes each, not OpenSSL's DER sequence
    def raw_signature(der)
      OpenSSL::ASN1.decode(der).value.map { |n| n.value.to_s(2).rjust(32, "\0") }.join
    end

    # Push services may contact the sender here about its pushes
    def subject
      address = Mail::Address.new(SmtpSettings.new.from_address).address
      "mailto:#{address}"
    rescue Mail::Field::ParseError
      "mailto:#{SmtpSettings::DEFAULT_FROM}"
    end

    def hkdf(ikm, salt:, info:, length:)
      OpenSSL::KDF.hkdf(ikm, salt: salt, info: info.b, length: length, hash: "SHA256")
    end

    def encode(bytes)
      Base64.urlsafe_encode64(bytes, padding: false)
    end

    def decode(value)
      Base64.urlsafe_decode64(value.to_s.tr("+/", "-_").delete("="))
    end
  end
end
