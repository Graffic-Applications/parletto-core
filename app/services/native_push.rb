# Push notifications to the iOS and Android apps (mobile/), next to Web Push:
# APNs for a NativePushDevice on ios, FCM for one on android. WebPushJob
# decides who is notified; this only sends.
#
# Each provider is configured from ENV (see NativePush::Apns and
# NativePush::Fcm) and is off while its variables are unset, so an install
# without Apple or Firebase keys sends nothing and logs nothing. Devices of a
# platform that is off are left alone: they work again once the keys are set.
#
#   NativePush.session do |push|
#     push.deliver(device, title:, body:, tag:, url:, badge:)
#   end
#
# A session keeps one connection per provider open for all its deliveries
# (Apple asks for that), and closes them at the end. Providers are shared by
# every thread and hold only their keys and tokens; connections are a
# session's own.
module NativePush
  # +status+ is the provider's HTTP status, or nil when it couldn't be reached
  class Error < StandardError
    attr_reader :status

    def initialize(message = nil, status: nil)
      super(message)
      @status = status
    end
  end

  # A day, as for Web Push: a phone that is off for longer gets nothing stale
  TTL = 24.hours.to_i

  class << self
    # The platforms whose provider has its keys: what the app may offer
    def platforms
      NativePushDevice::PLATFORMS.select { |platform| configured?(platform) }
    end

    def configured?(platform)
      provider(platform)&.configured? || false
    end

    def session
      batch = Batch.new
      yield batch
    ensure
      batch&.close
    end

    # The provider for a platform, built once from ENV (one without its
    # variables is there but not configured?). reset! drops them, for tests
    # that change ENV.
    def provider(platform)
      providers[platform.to_s] ||= case platform.to_s
      when "ios" then Apns.from_env
      when "android" then Fcm.from_env
      end
    end

    def reset!
      providers.clear
    end

    # Sets the provider for a platform, for tests
    def provider!(platform, provider)
      providers[platform.to_s] = provider
    end

    # A compact JWS: ES256 (APNs) or RS256 (Google OAuth)
    def jwt(header, claims, key)
      input = [ header, claims ].map { |part| encode(part.to_json) }.join(".")
      signature = key.sign("SHA256", input)
      signature = raw_ecdsa_signature(signature) if header[:alg] == "ES256"
      "#{input}.#{encode(signature)}"
    end

    private

    def providers
      @providers ||= {}
    end

    # ES256 wants r and s as 32 bytes each, not OpenSSL's DER sequence
    def raw_ecdsa_signature(der)
      OpenSSL::ASN1.decode(der).value.map { |n| n.value.to_s(2).rjust(32, "\0") }.join
    end

    def encode(bytes)
      Base64.urlsafe_encode64(bytes, padding: false)
    end
  end

  # One job's deliveries. deliver returns :delivered, or :gone when the
  # provider says the token is no longer valid and the device should be
  # deleted, or :off when the device's platform has no keys. It raises
  # NativePush::Error when the provider refused or couldn't be reached; the
  # connection is then dropped, so the next delivery opens a fresh one.
  class Batch
    def deliver(device, payload)
      provider = NativePush.provider(device.platform)
      return :off unless provider&.configured?

      client = clients[device.platform] ||= provider.connect
      payload = payload.merge(actions: true) if device.actions?
      provider.deliver(client, device.token, payload)
    rescue Error
      clients.delete(device.platform)&.close
      raise
    end

    def close
      clients.each_value(&:close)
      clients.clear
    end

    private

    def clients
      @clients ||= {}
    end
  end
end
