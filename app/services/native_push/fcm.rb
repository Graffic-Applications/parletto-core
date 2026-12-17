require "net/http"

module NativePush
  # Firebase Cloud Messaging, over the HTTP v1 API with a service account
  # from the Firebase project. On when one of these is set:
  #
  # - FCM_SERVICE_ACCOUNT: the service account's JSON key
  # - FCM_SERVICE_ACCOUNT_PATH: the path of that file
  #
  # The project comes from the key's project_id. An OAuth access token is
  # fetched with a JWT signed by the key and reused until shortly before it
  # expires.
  class Fcm
    ENDPOINT = "https://fcm.googleapis.com".freeze
    SCOPE = "https://www.googleapis.com/auth/firebase.messaging".freeze
    # Android shows these in the app's notification settings
    CHANNEL_ID = "messages".freeze
    OPEN_TIMEOUT = 5
    READ_TIMEOUT = 10
    # A token is renewed this long before Google's expiry
    TOKEN_MARGIN = 5.minutes

    # Whether FCM's error says the token will never work again: one it no
    # longer knows (404 UNREGISTERED) or one from another Firebase project
    # (403 SENDER_ID_MISMATCH). A 400 INVALID_ARGUMENT is also a bad token,
    # but only when it says so: a 400 for the message itself, or a 404 for a
    # wrong project, must not delete every device.
    def self.gone?(status, body)
      error = (JSON.parse(body)["error"] rescue nil) || {} # rubocop:disable Style/RescueModifier
      codes = Array(error["details"]).filter_map { |detail| detail["errorCode"] if detail.is_a?(Hash) }
      return true if codes.include?("UNREGISTERED") || codes.include?("SENDER_ID_MISMATCH")

      status == 400 && error["message"].to_s.match?(/registration token/i)
    end

    def self.from_env(env = ENV)
      json = env["FCM_SERVICE_ACCOUNT"].presence || (env["FCM_SERVICE_ACCOUNT_PATH"].presence && File.read(env["FCM_SERVICE_ACCOUNT_PATH"]))
      new(service_account: json && JSON.parse(json))
    rescue SystemCallError, JSON::ParserError => e
      Rails.logger.warn("NativePush::Fcm: off, the service account can't be read: #{e.class}: #{e.message}")
      new(service_account: nil)
    end

    # +endpoint+ is only set by the tests
    def initialize(service_account:, endpoint: ENDPOINT)
      account = service_account || {}
      @project_id = account["project_id"].presence
      @client_email = account["client_email"].presence
      @token_uri = account["token_uri"].presence || "https://oauth2.googleapis.com/token"
      @key = parse_key(account["private_key"])
      @endpoint = URI(endpoint)
      @mutex = Mutex.new
    end

    def configured?
      @project_id.present? && @client_email.present? && @key.present?
    end

    def connect
      HttpClient.new(@endpoint)
    end

    def deliver(client, token, payload)
      response = client.post("/v1/projects/#{@project_id}/messages:send",
        headers: { "Authorization" => "Bearer #{access_token}", "Content-Type" => "application/json" },
        body: { message: message(token, payload) }.to_json)
      return :delivered if response.status == 200
      return :gone if self.class.gone?(response.status, response.body)

      forget_token if response.status == 401
      raise Error.new("FCM HTTP #{response.status}", status: response.status)
    end

    # A notification message: Android shows it while the app is in the
    # background, and the app gets data (all strings) when it is tapped.
    # The tag replaces the previous notification of the same channel or
    # thread, as for Web Push, a mention's being its own (WebPushJob#payload_for);
    # notification_count is the app icon's badge
    # where the launcher shows one.
    #
    # An app that draws its own notifications (+payload[:actions]+, from
    # NativePushDevice#actions) gets a data-only message instead: Android
    # can't put Reply and Mark as read on one it shows itself, so the app's
    # ParlettoMessagingService shows it from the data. The ids are only
    # those the two actions need.
    def message(token, payload)
      return data_message(token, payload) if payload[:actions]

      notification = { channel_id: CHANNEL_ID, tag: payload[:tag] }
      notification[:notification_count] = payload[:badge] if payload[:badge]
      {
        token: token,
        notification: { title: payload[:title], body: payload[:body] },
        data: { url: payload[:url].to_s, tag: payload[:tag].to_s },
        android: { priority: "HIGH", ttl: "#{TTL}s", notification: notification.compact }
      }
    end

    ACTION_IDS = %i[organization_id channel_id message_id thread_root_id].freeze

    def data_message(token, payload)
      data = { title: payload[:title], body: payload[:body], url: payload[:url], tag: payload[:tag], badge: payload[:badge] }
      data.merge!(payload.slice(*ACTION_IDS))
      {
        token: token,
        data: data.compact.transform_values(&:to_s),
        android: { priority: "HIGH", ttl: "#{TTL}s" }
      }
    end

    def access_token(now: Time.current)
      @mutex.synchronize do
        fetch_access_token(now) if @access_token.nil? || @access_token_expires_at <= now + TOKEN_MARGIN
        @access_token
      end
    end

    private

    def fetch_access_token(now)
      assertion = NativePush.jwt({ alg: "RS256", typ: "JWT" },
        { iss: @client_email, scope: SCOPE, aud: @token_uri, iat: now.to_i, exp: (now + 1.hour).to_i }, @key)
      uri = URI(@token_uri)
      client = HttpClient.new(uri)
      response = client.post(uri.request_uri,
        headers: { "Content-Type" => "application/x-www-form-urlencoded" },
        body: URI.encode_www_form(grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: assertion))
      raise Error.new("FCM access token: HTTP #{response.status}", status: response.status) unless response.status == 200

      token = JSON.parse(response.body)
      @access_token = token.fetch("access_token")
      @access_token_expires_at = now + token.fetch("expires_in", 3600).to_i
    rescue JSON::ParserError, KeyError => e
      raise Error, "FCM access token: #{e.class}: #{e.message}"
    ensure
      client&.close
    end

    def forget_token
      @mutex.synchronize { @access_token = nil }
    end

    def parse_key(pem)
      return if pem.blank?

      OpenSSL::PKey::RSA.new(pem)
    rescue OpenSSL::PKey::PKeyError => e
      Rails.logger.warn("NativePush::Fcm: off, the service account's private_key can't be read: #{e.message}")
      nil
    end

    # A kept-alive HTTP/1.1 connection to one origin, with the same
    # interface as Http2Client
    class HttpClient
      def initialize(uri)
        @http = Net::HTTP.new(uri.host, uri.port, nil)
        @http.use_ssl = uri.scheme == "https"
        @http.open_timeout = OPEN_TIMEOUT
        @http.read_timeout = READ_TIMEOUT
        @http.write_timeout = READ_TIMEOUT
      end

      def post(path, headers:, body:)
        @http.start unless @http.started?
        response = @http.post(path, body, headers)
        Http2Client::Response.new(status: response.code.to_i, headers: response.to_hash, body: response.body.to_s)
      rescue SystemCallError, IOError, Timeout::Error, OpenSSL::SSL::SSLError, SocketError, Net::HTTPBadResponse => e
        close
        raise Error, "#{e.class}: #{e.message}"
      end

      def close
        @http.finish if @http.started?
      rescue IOError
        nil
      end
    end
  end
end
