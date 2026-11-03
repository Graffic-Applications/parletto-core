# The VAPID key pair (RFC 8292) the server signs Web Push requests with
# (PCORE-285). Browsers subscribe with the public key, and a push service only
# accepts pushes for that subscription signed by the matching private key.
#
# Keys set in the credentials (web_push.vapid_public_key and
# vapid_private_key, base64url: the raw 65-byte point and 32-byte scalar, as
# `npx web-push generate-vapid-keys` prints them) win. Without them, the key
# is derived from secret_key_base, like the Active Record encryption keys
# (PCORE-271), so it stays the same across boots with no new variables.
# Changing SECRET_KEY_BASE changes the key: every browser has to subscribe
# again from Settings → Notifications.
#
# Plain OpenSSL rather than the web-push gem: the gem requires the openssl
# gem 4.x, which the Docker image can't build (no libssl-dev).
module WebPushKeys
  CURVE = "prime256v1".freeze

  class << self
    # base64url of the uncompressed public point, for applicationServerKey
    def public_key
      Base64.urlsafe_encode64(key.public_key.to_octet_string(:uncompressed), padding: false)
    end

    # The OpenSSL::PKey::EC that signs the VAPID JWT (PCORE-286)
    def key
      @key ||= from_credentials || derived
    end

    def reset!
      @key = nil
    end

    private

    def from_credentials
      private_key = Rails.application.credentials.dig(:web_push, :vapid_private_key)
      return if private_key.blank?

      ec = build(OpenSSL::BN.new(decode(private_key), 2))
      public_key = Rails.application.credentials.dig(:web_push, :vapid_public_key)
      if public_key.present? && decode(public_key) != ec.public_key.to_octet_string(:uncompressed)
        raise ArgumentError, "web_push.vapid_public_key doesn't match web_push.vapid_private_key"
      end

      ec
    end

    # A scalar in 1...n from 32 bytes of key_generator output
    def derived
      seed = Rails.application.key_generator.generate_key("web_push/vapid_private_key", 32)
      order = group.order
      build(OpenSSL::BN.new(seed, 2) % (order - 1) + 1)
    end

    # OpenSSL 3 keys are immutable, so the key is read from an ECPrivateKey
    # structure (RFC 5915) built around the scalar
    def build(scalar)
      point = group.generator.mul(scalar)
      der = OpenSSL::ASN1::Sequence([
        OpenSSL::ASN1::Integer(1),
        OpenSSL::ASN1::OctetString(scalar.to_s(2).rjust(32, "\0")),
        OpenSSL::ASN1::ObjectId(CURVE, 0, :EXPLICIT),
        OpenSSL::ASN1::BitString(point.to_octet_string(:uncompressed), 1, :EXPLICIT)
      ]).to_der
      OpenSSL::PKey::EC.new(der)
    end

    def group
      OpenSSL::PKey::EC::Group.new(CURVE)
    end

    def decode(value)
      Base64.urlsafe_decode64(value.to_s.delete("="))
    end
  end
end
