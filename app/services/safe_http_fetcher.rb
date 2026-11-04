require "ipaddr"
require "net/http"
require "socket"

# Fetches a page from the public internet for a server-side feature (link
# previews), or POSTs to one (outgoing webhooks, PCORE-272), with guards
# against server-side request forgery:
#
# - only http and https on their default ports, no credentials in the URL
# - the host is resolved here and every address it resolves to must be
#   public. Private, loopback, link-local, CGNAT, multicast and reserved
#   ranges are refused, for IPv4 and IPv6 (including IPv4-mapped IPv6).
# - the connection goes to the address that was checked (Net::HTTP#ipaddr),
#   so a second DNS lookup can't swap in an internal address
# - redirects are followed by hand, at most MAX_REDIRECTS, and each hop is
#   checked again from scratch. A POST never follows a redirect.
# - short connect/read timeouts plus an overall deadline, and the body is
#   streamed and abandoned once it passes the size cap
# - never goes through a proxy from the environment
class SafeHttpFetcher
  class Error < StandardError; end
  class InvalidUrl < Error; end
  class BlockedAddress < Error; end
  class TooManyRedirects < Error; end
  class ResponseTooLarge < Error; end
  class RequestFailed < Error; end

  Response = Data.define(:url, :status, :content_type, :body)

  MAX_REDIRECTS = 3
  MAX_BODY_BYTES = 1.megabyte
  MAX_URL_LENGTH = 2048
  DNS_TIMEOUT = 2
  OPEN_TIMEOUT = 3
  READ_TIMEOUT = 5
  TOTAL_TIMEOUT = 10
  POST_TIMEOUT = 5
  DEFAULT_PORTS = { "http" => 80, "https" => 443 }.freeze
  USER_AGENT = "ParlettoBot/1.0 (link preview)".freeze

  BLOCKED_RANGES = %w[
    0.0.0.0/8
    10.0.0.0/8
    100.64.0.0/10
    127.0.0.0/8
    169.254.0.0/16
    172.16.0.0/12
    192.0.0.0/24
    192.0.2.0/24
    192.88.99.0/24
    192.168.0.0/16
    198.18.0.0/15
    198.51.100.0/24
    203.0.113.0/24
    224.0.0.0/4
    240.0.0.0/4
    ::/96
    ::ffff:0:0/96
    64:ff9b::/96
    64:ff9b:1::/48
    100::/64
    2001::/32
    2001:db8::/32
    2002::/16
    fc00::/7
    fe80::/10
    fec0::/10
    ff00::/8
  ].map { |range| IPAddr.new(range) }.freeze

  REDIRECT_STATUSES = [ 301, 302, 303, 307, 308 ].freeze

  # True when the address must not be fetched. Unparseable input counts as blocked.
  def self.blocked_ip?(ip)
    addr = ip.is_a?(IPAddr) ? ip : IPAddr.new(ip.to_s)
    addr = addr.native if addr.ipv4_mapped?
    BLOCKED_RANGES.any? { |range| range.family == addr.family && range.include?(addr) }
  rescue IPAddr::Error
    true
  end

  def self.get(url, **options)
    new(**options).get(url)
  end

  def self.post(url, body:, content_type:, headers: {}, **options)
    new(**options).post(url, body: body, content_type: content_type, headers: headers)
  end

  # resolver: host -> array of IP strings. connection_factory: (uri, ip) -> a
  # Net::HTTP-like object. Both are injectable so tests never touch the network.
  def initialize(resolver: nil, connection_factory: nil, max_bytes: MAX_BODY_BYTES,
                 content_types: [ "text/html", "application/xhtml+xml" ], user_agent: USER_AGENT)
    @resolver = resolver || method(:resolve)
    @connection_factory = connection_factory || method(:build_connection)
    @max_bytes = max_bytes
    @content_types = content_types
    @user_agent = user_agent
  end

  # Returns the Response of the final hop, which is always a 2xx with one of
  # the accepted content types. Raises a SafeHttpFetcher::Error subclass when
  # the fetch is refused or fails.
  def get(url)
    deadline = monotonic_now + TOTAL_TIMEOUT
    uri = parse_url(url)

    (MAX_REDIRECTS + 1).times do
      raise RequestFailed, "Timed out" if monotonic_now > deadline

      ip = public_ip_for(uri.hostname)
      response = request(uri, ip, deadline)
      location = response.delete(:location)
      return Response.new(url: uri.to_s, **response) unless location

      uri = parse_url(resolve_location(uri, location))
    end

    raise TooManyRedirects, "More than #{MAX_REDIRECTS} redirects"
  end

  # POSTs +body+ once and returns the Response, whatever its status and
  # content type, within POST_TIMEOUT. A redirect is returned as it is, never
  # followed, so it can't lead anywhere that wasn't checked. Raises a
  # SafeHttpFetcher::Error subclass when the request is refused or fails.
  # +headers+ are added to the request (Web Push's TTL and Authorization).
  def post(url, body:, content_type:, headers: {})
    deadline = monotonic_now + POST_TIMEOUT
    uri = parse_url(url)
    ip = public_ip_for(uri.hostname)

    post = Net::HTTP::Post.new(uri.request_uri)
    post["User-Agent"] = user_agent
    post["Content-Type"] = content_type
    post["Accept"] = "application/json, text/plain, */*"
    post["Accept-Encoding"] = "identity"
    headers.each { |name, value| post[name] = value }
    post.body = body

    result = perform(uri, ip, post) do |response|
      if response["content-length"].to_i > max_bytes
        raise ResponseTooLarge, "Response is larger than #{max_bytes} bytes"
      end

      { status: response.code.to_i, content_type: content_type_of(response), body: read_capped_body(response, deadline) }
    end
    Response.new(url: uri.to_s, **result)
  end

  # Net::HTTP set up to connect to the checked address, with no proxy.
  def build_connection(uri, ip)
    http = Net::HTTP.new(uri.hostname, uri.port, nil)
    http.ipaddr = ip
    http.use_ssl = uri.scheme == "https"
    http.open_timeout = OPEN_TIMEOUT
    http.ssl_timeout = OPEN_TIMEOUT
    http.read_timeout = READ_TIMEOUT
    http.write_timeout = READ_TIMEOUT
    http.max_retries = 0
    http
  end

  private

  attr_reader :resolver, :connection_factory, :max_bytes, :content_types, :user_agent

  def parse_url(url)
    raise InvalidUrl, "URL is too long" if url.to_s.length > MAX_URL_LENGTH

    uri = URI.parse(url.to_s.strip)
    scheme = uri.scheme&.downcase
    raise InvalidUrl, "Only http and https URLs can be fetched" unless DEFAULT_PORTS.key?(scheme)
    raise InvalidUrl, "URL has no host" if uri.hostname.blank?
    raise InvalidUrl, "URLs with credentials are not fetched" if uri.userinfo.present?
    raise InvalidUrl, "Only the default port is allowed" unless uri.port == DEFAULT_PORTS[scheme]

    uri.scheme = scheme
    uri.fragment = nil
    uri
  rescue URI::Error => e
    raise InvalidUrl, e.message
  end

  def resolve_location(uri, location)
    URI.join(uri.to_s, location.to_s.strip).to_s
  rescue URI::Error, ArgumentError => e
    raise InvalidUrl, "Bad redirect location: #{e.message}"
  end

  def public_ip_for(host)
    ips = Array(resolver.call(host)).map(&:to_s).uniq
    raise RequestFailed, "#{host} did not resolve" if ips.empty?

    # Refuse the host if any of its addresses is internal, not just the one
    # we would pick, so round-robin DNS can't sneak one in.
    blocked = ips.find { |ip| self.class.blocked_ip?(ip) }
    raise BlockedAddress, "#{host} resolves to a non-public address" if blocked

    ips.first
  end

  def resolve(host)
    Addrinfo.getaddrinfo(host, nil, nil, :STREAM, timeout: DNS_TIMEOUT).map(&:ip_address)
  rescue SocketError, IO::TimeoutError, SystemCallError => e
    raise RequestFailed, "Could not resolve #{host}: #{e.message}"
  end

  def request(uri, ip, deadline)
    get = Net::HTTP::Get.new(uri.request_uri)
    get["User-Agent"] = user_agent
    get["Accept"] = content_types.join(", ")
    # Ask for an uncompressed body so the size cap applies to what we parse.
    get["Accept-Encoding"] = "identity"

    perform(uri, ip, get) { |response| handle_response(response, deadline) }
  end

  # Sends +http_request+ to the checked +ip+ and returns what the block makes
  # of the response
  def perform(uri, ip, http_request)
    http = connection_factory.call(uri, ip)
    result = nil
    http.start do |conn|
      conn.request(http_request) do |response|
        result = yield response
      end
    end
    result
  rescue Error
    raise
  rescue Timeout::Error, OpenSSL::SSL::SSLError, SystemCallError, IOError, SocketError,
         Net::HTTPBadResponse, Net::HTTPHeaderSyntaxError, Zlib::Error => e
    raise RequestFailed, "#{e.class}: #{e.message}"
  end

  # Raising here (inside Net::HTTP's response block) closes the connection
  # without reading the rest of the body.
  def handle_response(response, deadline)
    status = response.code.to_i
    content_type = content_type_of(response)

    if REDIRECT_STATUSES.include?(status)
      location = response["location"]
      raise RequestFailed, "Redirect without a location" if location.blank?

      read_capped_body(response, deadline)
      return { status: status, content_type: content_type, location: location, body: "" }
    end

    raise RequestFailed, "HTTP #{status}" unless (200..299).cover?(status)
    raise RequestFailed, "Unsupported content type #{content_type.inspect}" unless content_types.include?(content_type)
    if response["content-length"].to_i > max_bytes
      raise ResponseTooLarge, "Response is larger than #{max_bytes} bytes"
    end

    { status: status, content_type: content_type, location: nil, body: read_capped_body(response, deadline) }
  end

  def content_type_of(response)
    response["content-type"].to_s.split(";").first.to_s.strip.downcase
  end

  # Reads the body in chunks, giving up past max_bytes or the deadline.
  def read_capped_body(response, deadline)
    body = +""
    body.force_encoding(Encoding::BINARY)
    response.read_body do |chunk|
      raise RequestFailed, "Timed out reading the response" if monotonic_now > deadline

      body << chunk
      raise ResponseTooLarge, "Response is larger than #{max_bytes} bytes" if body.bytesize > max_bytes
    end
    body
  end

  def monotonic_now
    Process.clock_gettime(Process::CLOCK_MONOTONIC)
  end
end
