module NativePush
  # Apple Push Notification service, over HTTP/2 with a token key (.p8) from
  # the Apple Developer account. On when all of these are set:
  #
  # - APNS_KEY_ID: the key's ID
  # - APNS_TEAM_ID: the Apple Developer team ID
  # - APNS_KEY: the .p8 file's contents, or APNS_KEY_PATH: its path
  #
  # and optionally APNS_TOPIC, the app's bundle ID (com.parletto.app unless
  # the app was built under another), and APNS_ENVIRONMENT=sandbox for
  # development builds of the app, whose tokens only the sandbox accepts.
  #
  # The provider token (an ES256 JWT) is made once and reused for
  # TOKEN_LIFETIME: Apple refuses one older than an hour and also one renewed
  # more often than every twenty minutes.
  class Apns
    HOSTS = { "production" => "api.push.apple.com", "sandbox" => "api.sandbox.push.apple.com" }.freeze
    DEFAULT_TOPIC = "com.parletto.app".freeze
    TOKEN_LIFETIME = 50.minutes
    # Apple's reasons for a token that will never work again (400), besides
    # 410 Unregistered
    GONE_REASONS = %w[BadDeviceToken DeviceTokenNotForTopic Unregistered].freeze
    # Reasons the provider token itself was refused: make a new one next time
    TOKEN_REASONS = %w[ExpiredProviderToken InvalidProviderToken].freeze

    def self.from_env(env = ENV)
      key = env["APNS_KEY"].presence || (env["APNS_KEY_PATH"].presence && File.read(env["APNS_KEY_PATH"]))
      new(key_id: env["APNS_KEY_ID"], team_id: env["APNS_TEAM_ID"], key: key,
        topic: env["APNS_TOPIC"].presence || DEFAULT_TOPIC,
        environment: env["APNS_ENVIRONMENT"].presence || "production")
    rescue SystemCallError => e
      Rails.logger.warn("NativePush::Apns: off, APNS_KEY_PATH can't be read: #{e.message}")
      new(key_id: nil, team_id: nil, key: nil)
    end

    attr_reader :topic, :host

    # +host+ and +port+ are only set by the tests
    def initialize(key_id:, team_id:, key:, topic: DEFAULT_TOPIC, environment: "production", host: nil, port: 443, cert_store: nil)
      @key_id = key_id.presence
      @team_id = team_id.presence
      @key = parse_key(key)
      @topic = topic
      @host = host || HOSTS.fetch(environment.to_s) { HOSTS["production"] }
      @port = port
      @cert_store = cert_store
      @mutex = Mutex.new
    end

    def configured?
      @key_id.present? && @team_id.present? && @key.present?
    end

    def connect
      Http2Client.new(@host, @port, cert_store: @cert_store)
    end

    # +payload+ is WebPushJob's { title, body, tag, url } plus an optional
    # badge
    def deliver(client, token, payload)
      response = client.post("/3/device/#{token}", headers: headers(payload), body: body(payload).to_json)
      return :delivered if response.status == 200

      reason = (JSON.parse(response.body)["reason"] rescue nil) # rubocop:disable Style/RescueModifier
      return :gone if response.status == 410 || (response.status == 400 && GONE_REASONS.include?(reason))

      forget_token if response.status == 403 && TOKEN_REASONS.include?(reason)
      raise Error.new("APNs HTTP #{response.status} #{reason}".strip, status: response.status)
    end

    # The aps dictionary is what iOS shows; url and tag are for the app, which
    # opens url when the notification is tapped. thread-id groups a channel's
    # or thread's notifications, and apns-collapse-id replaces the previous
    # one, as the tag does for Web Push.
    def body(payload)
      aps = { alert: { title: payload[:title], body: payload[:body] }, sound: "default", "thread-id": payload[:tag] }
      aps[:badge] = payload[:badge] if payload[:badge]
      { aps: aps, url: payload[:url], tag: payload[:tag] }
    end

    def headers(payload)
      {
        "authorization" => "bearer #{provider_token}",
        "apns-topic" => @topic,
        "apns-push-type" => "alert",
        "apns-priority" => "10",
        "apns-expiration" => (Time.current.to_i + TTL).to_s,
        "apns-collapse-id" => payload[:tag].to_s.first(64)
      }.compact_blank
    end

    def provider_token(now: Time.current)
      @mutex.synchronize do
        if @token.nil? || @token_issued_at <= now - TOKEN_LIFETIME
          @token = NativePush.jwt({ alg: "ES256", kid: @key_id }, { iss: @team_id, iat: now.to_i }, @key)
          @token_issued_at = now
        end
        @token
      end
    end

    private

    def forget_token
      @mutex.synchronize { @token = nil }
    end

    def parse_key(pem)
      return if pem.blank?

      OpenSSL::PKey::EC.new(pem.to_s.gsub("\\n", "\n"))
    rescue OpenSSL::PKey::PKeyError => e
      Rails.logger.warn("NativePush::Apns: off, APNS_KEY is not a .p8 key: #{e.message}")
      nil
    end
  end
end
