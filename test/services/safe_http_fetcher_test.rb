require "test_helper"

# No real network: DNS goes through a stub resolver and HTTP through fake
# connections that serve canned responses.
class SafeHttpFetcherTest < ActiveSupport::TestCase
  class FakeResponse
    def initialize(code:, headers: {}, chunks: [])
      @code = code
      @headers = headers.transform_keys(&:downcase)
      @chunks = chunks
    end

    def code = @code.to_s
    def [](name) = @headers[name.downcase]

    def read_body
      @chunks.each { |chunk| yield chunk }
    end
  end

  class FakeConnection
    def initialize(response, error: nil)
      @response = response
      @error = error
    end

    def start
      raise @error if @error

      yield self
    end

    def request(_request)
      yield @response
    end
  end

  HTML = { "Content-Type" => "text/html; charset=utf-8" }.freeze

  def setup
    @dns = { "example.com" => [ "93.184.216.34" ] }
    @pages = {}
    @connections = []
  end

  def fetcher(**options)
    SafeHttpFetcher.new(
      resolver: ->(host) { @dns.fetch(host) { raise "unexpected DNS lookup for #{host}" } },
      connection_factory: lambda { |uri, ip|
        @connections << [ uri.to_s, ip ]
        page = @pages.fetch(uri.to_s) { raise "unexpected request to #{uri}" }
        page.is_a?(Exception) ? FakeConnection.new(nil, error: page) : FakeConnection.new(page)
      },
      **options
    )
  end

  def html_page(body = "<title>Hi</title>")
    FakeResponse.new(code: 200, headers: HTML, chunks: [ body ])
  end

  def redirect_to(location, code: 302)
    FakeResponse.new(code: code, headers: { "Location" => location })
  end

  # --- blocked_ip? ---

  test "blocks private, loopback, link-local and other non-public IPv4 addresses" do
    %w[
      0.0.0.0 10.1.2.3 100.64.0.1 127.0.0.1 127.255.255.254 169.254.169.254
      172.16.0.1 172.31.255.255 192.0.0.1 192.168.1.1 198.18.0.1 224.0.0.1 255.255.255.255
    ].each do |ip|
      assert SafeHttpFetcher.blocked_ip?(ip), "#{ip} should be blocked"
    end
  end

  test "blocks loopback, unique-local, link-local and IPv4-mapped IPv6 addresses" do
    %w[
      :: ::1 fe80::1 fc00::1 fd12:3456::1 ff02::1 ::ffff:127.0.0.1 ::ffff:10.0.0.1
      ::ffff:169.254.169.254 64:ff9b::a00:1 2002:7f00:1::1
    ].each do |ip|
      assert SafeHttpFetcher.blocked_ip?(ip), "#{ip} should be blocked"
    end
  end

  test "allows public addresses" do
    %w[93.184.216.34 8.8.8.8 172.32.0.1 2606:4700:4700::1111 ::ffff:93.184.216.34].each do |ip|
      assert_not SafeHttpFetcher.blocked_ip?(ip), "#{ip} should be allowed"
    end
  end

  test "treats unparseable addresses as blocked" do
    assert SafeHttpFetcher.blocked_ip?("not-an-ip")
  end

  # --- URL checks ---

  test "refuses non-http schemes, credentials, non-default ports and overlong URLs" do
    [
      "ftp://example.com/file",
      "file:///etc/passwd",
      "gopher://example.com/",
      "javascript:alert(1)",
      "http://user:pass@example.com/",
      "http://example.com:8080/",
      "https://example.com:80/",
      "http:///nohost",
      "https://example.com/#{'a' * 2100}"
    ].each do |url|
      assert_raises(SafeHttpFetcher::InvalidUrl, url) { fetcher.get(url) }
    end
    assert_empty @connections
  end

  # --- DNS checks ---

  test "refuses a host that resolves to a private address" do
    @dns["internal.example"] = [ "10.0.0.5" ]

    assert_raises(SafeHttpFetcher::BlockedAddress) { fetcher.get("http://internal.example/") }
    assert_empty @connections
  end

  test "refuses a host when any of its addresses is private" do
    @dns["mixed.example"] = [ "93.184.216.34", "127.0.0.1" ]

    assert_raises(SafeHttpFetcher::BlockedAddress) { fetcher.get("http://mixed.example/") }
    assert_empty @connections
  end

  test "refuses IP literals in non-public ranges" do
    @dns["127.0.0.1"] = [ "127.0.0.1" ]
    @dns["169.254.169.254"] = [ "169.254.169.254" ]
    @dns["::1"] = [ "::1" ]

    [ "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/" ].each do |url|
      assert_raises(SafeHttpFetcher::BlockedAddress, url) { fetcher.get(url) }
    end
    assert_empty @connections
  end

  test "refuses a host that does not resolve" do
    @dns["nowhere.example"] = []

    assert_raises(SafeHttpFetcher::RequestFailed) { fetcher.get("http://nowhere.example/") }
  end

  test "connects to the address it checked" do
    @pages["https://example.com/page"] = html_page

    response = fetcher.get("https://example.com/page")

    assert_equal [ [ "https://example.com/page", "93.184.216.34" ] ], @connections
    assert_equal 200, response.status
    assert_equal "text/html", response.content_type
    assert_equal "<title>Hi</title>", response.body
    assert_equal "https://example.com/page", response.url
  end

  # --- redirects ---

  test "follows a redirect and checks the new host" do
    @dns["www.example.com"] = [ "93.184.216.35" ]
    @pages["http://example.com/"] = redirect_to("https://www.example.com/landing")
    @pages["https://www.example.com/landing"] = html_page

    response = fetcher.get("http://example.com/")

    assert_equal "https://www.example.com/landing", response.url
    assert_equal [ "93.184.216.34", "93.184.216.35" ], @connections.map(&:last)
  end

  test "resolves relative redirect locations" do
    @pages["https://example.com/a/b"] = redirect_to("../c", code: 301)
    @pages["https://example.com/c"] = html_page

    assert_equal "https://example.com/c", fetcher.get("https://example.com/a/b").url
  end

  test "refuses a redirect to a private host" do
    @dns["metadata.internal"] = [ "169.254.169.254" ]
    @pages["https://example.com/"] = redirect_to("http://metadata.internal/latest/meta-data/")

    assert_raises(SafeHttpFetcher::BlockedAddress) { fetcher.get("https://example.com/") }
    assert_equal 1, @connections.size
  end

  test "refuses a redirect to a loopback IP literal" do
    @dns["127.0.0.1"] = [ "127.0.0.1" ]
    @pages["https://example.com/"] = redirect_to("http://127.0.0.1/admin")

    assert_raises(SafeHttpFetcher::BlockedAddress) { fetcher.get("https://example.com/") }
  end

  test "refuses a redirect to a disallowed scheme or port" do
    @pages["https://example.com/"] = redirect_to("file:///etc/passwd")
    assert_raises(SafeHttpFetcher::InvalidUrl) { fetcher.get("https://example.com/") }

    @pages["https://example.com/"] = redirect_to("http://example.com:6379/")
    assert_raises(SafeHttpFetcher::InvalidUrl) { fetcher.get("https://example.com/") }
  end

  test "stops after the redirect limit" do
    (0..SafeHttpFetcher::MAX_REDIRECTS).each do |i|
      @pages["https://example.com/#{i}"] = redirect_to("/#{i + 1}")
    end

    assert_raises(SafeHttpFetcher::TooManyRedirects) { fetcher.get("https://example.com/0") }
    assert_equal SafeHttpFetcher::MAX_REDIRECTS + 1, @connections.size
  end

  # --- responses ---

  test "gives up once the body passes the size cap" do
    chunks = Array.new(10) { "x" * 100 }
    @pages["https://example.com/"] = FakeResponse.new(code: 200, headers: HTML, chunks: chunks)

    assert_raises(SafeHttpFetcher::ResponseTooLarge) { fetcher(max_bytes: 500).get("https://example.com/") }
  end

  test "refuses a response whose Content-Length is over the cap before reading it" do
    @pages["https://example.com/"] = FakeResponse.new(
      code: 200, headers: HTML.merge("Content-Length" => "5000"), chunks: [ "never read" ]
    )

    assert_raises(SafeHttpFetcher::ResponseTooLarge) { fetcher(max_bytes: 500).get("https://example.com/") }
  end

  test "refuses responses that are not HTML" do
    @pages["https://example.com/file.zip"] = FakeResponse.new(
      code: 200, headers: { "Content-Type" => "application/zip" }, chunks: [ "PK" ]
    )

    assert_raises(SafeHttpFetcher::RequestFailed) { fetcher.get("https://example.com/file.zip") }
  end

  test "refuses error statuses" do
    @pages["https://example.com/missing"] = FakeResponse.new(code: 404, headers: HTML, chunks: [ "nope" ])

    assert_raises(SafeHttpFetcher::RequestFailed) { fetcher.get("https://example.com/missing") }
  end

  test "turns timeouts and connection errors into RequestFailed" do
    [ Net::OpenTimeout.new, Net::ReadTimeout.new, Errno::ECONNREFUSED.new, OpenSSL::SSL::SSLError.new ].each do |error|
      @pages["https://example.com/"] = error
      assert_raises(SafeHttpFetcher::RequestFailed, error.class.name) { fetcher.get("https://example.com/") }
    end
  end

  # --- post (outgoing webhooks, PCORE-272) ---

  test "post returns the response whatever its status and content type" do
    @pages["https://example.com/hook"] = FakeResponse.new(code: 404, headers: { "Content-Type" => "application/json" }, chunks: [ "{}" ])

    response = fetcher.post("https://example.com/hook", body: "a=1", content_type: "application/x-www-form-urlencoded")

    assert_equal 404, response.status
    assert_equal "application/json", response.content_type
    assert_equal "{}", response.body
  end

  test "post never follows a redirect" do
    @pages["https://example.com/hook"] = redirect_to("http://127.0.0.1/admin")

    response = fetcher.post("https://example.com/hook", body: "", content_type: "text/plain")

    assert_equal 302, response.status
    assert_equal [ [ "https://example.com/hook", "93.184.216.34" ] ], @connections
  end

  test "post refuses hosts that resolve to a private address, and oversize answers" do
    @dns["internal.example.com"] = [ "192.168.1.10" ]
    assert_raises(SafeHttpFetcher::BlockedAddress) do
      fetcher.post("https://internal.example.com/hook", body: "", content_type: "text/plain")
    end
    assert_empty @connections

    @pages["https://example.com/hook"] = FakeResponse.new(code: 200, chunks: [ "x" * 20 ])
    assert_raises(SafeHttpFetcher::ResponseTooLarge) do
      fetcher(max_bytes: 10).post("https://example.com/hook", body: "", content_type: "text/plain")
    end
  end

  # --- connection setup ---

  test "builds a connection pinned to the checked IP with short timeouts and no proxy" do
    http = SafeHttpFetcher.new.build_connection(URI("https://example.com/page"), "93.184.216.34")

    assert_equal "example.com", http.address
    assert_equal "93.184.216.34", http.ipaddr
    assert http.use_ssl?
    assert_not http.proxy?
    assert_equal SafeHttpFetcher::OPEN_TIMEOUT, http.open_timeout
    assert_equal SafeHttpFetcher::READ_TIMEOUT, http.read_timeout
    assert_equal 0, http.max_retries
    assert_not http.started?
  end

  test "ignores a proxy configured in the environment" do
    original = ENV["http_proxy"]
    ENV["http_proxy"] = "http://10.0.0.1:3128"

    http = SafeHttpFetcher.new.build_connection(URI("http://example.com/"), "93.184.216.34")

    assert_not http.proxy?
  ensure
    ENV["http_proxy"] = original
  end
end
