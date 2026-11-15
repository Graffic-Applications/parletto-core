require "socket"

module NativePush
  # A minimal HTTP/2 client over TLS, for APNs, which accepts nothing else.
  # The http-2 gem does the framing; this owns the socket. One request at a
  # time on one connection, which stays open for the next until close.
  #
  # Only for a fixed provider host from the code, so there are no SSRF guards
  # here as there are in SafeHttpFetcher.
  class Http2Client
    Response = Data.define(:status, :headers, :body)

    OPEN_TIMEOUT = 5
    REQUEST_TIMEOUT = 10
    READ_SIZE = 16_384

    # +cert_store+ is only set by the tests, which talk to a local server
    def initialize(host, port = 443, cert_store: nil)
      @host = host
      @port = port
      @cert_store = cert_store
    end

    # Raises NativePush::Error when the request couldn't be made or answered
    def post(path, headers:, body:)
      connect unless @connection

      response_headers = {}
      data = +""
      done = false
      stream = @connection.new_stream
      stream.on(:headers) { |pairs| pairs.each { |name, value| response_headers[name] = value } }
      stream.on(:data) { |chunk| data << chunk }
      stream.on(:close) { done = true }
      stream.headers({ ":method" => "POST", ":scheme" => "https", ":authority" => @host, ":path" => path }
        .merge(headers.transform_keys { |name| name.to_s.downcase }), end_stream: false)
      stream.data(body)

      read_until(Process.clock_gettime(Process::CLOCK_MONOTONIC) + REQUEST_TIMEOUT) { done }
      Response.new(status: response_headers[":status"].to_i, headers: response_headers, body: data)
    rescue HTTP2::Error::Error, SystemCallError, IOError, OpenSSL::SSL::SSLError, SocketError => e
      close
      raise Error, "#{e.class}: #{e.message}"
    end

    def close
      @connection&.goaway rescue nil # rubocop:disable Style/RescueModifier
      @socket&.close rescue nil # rubocop:disable Style/RescueModifier
      @connection = @socket = nil
    end

    private

    def connect
      tcp = Socket.tcp(@host, @port, connect_timeout: OPEN_TIMEOUT)
      context = OpenSSL::SSL::SSLContext.new
      context.set_params(verify_mode: OpenSSL::SSL::VERIFY_PEER)
      context.cert_store = @cert_store if @cert_store
      context.alpn_protocols = [ "h2" ]
      @socket = OpenSSL::SSL::SSLSocket.new(tcp, context)
      @socket.sync_close = true
      @socket.hostname = @host
      wait_for_handshake
      @socket.post_connection_check(@host)
      raise Error, "#{@host} did not offer HTTP/2" unless @socket.alpn_protocol == "h2"

      @connection = HTTP2::Client.new
      @connection.on(:frame) { |bytes| @socket.write(bytes) }
      @connection.send_connection_preface
    rescue Error
      close
      raise
    end

    def wait_for_handshake
      deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + OPEN_TIMEOUT
      loop do
        case @socket.connect_nonblock(exception: false)
        when :wait_readable then wait(:read, deadline)
        when :wait_writable then wait(:write, deadline)
        else return
        end
      end
    end

    # Feeds what the server sends to the connection until the block is true
    def read_until(deadline)
      until yield
        chunk = @socket.read_nonblock(READ_SIZE, exception: false)
        case chunk
        when :wait_readable then wait(:read, deadline)
        when :wait_writable then wait(:write, deadline)
        when nil then raise Error, "#{@host} closed the connection"
        else @connection << chunk
        end
      end
    end

    def wait(direction, deadline)
      remaining = deadline - Process.clock_gettime(Process::CLOCK_MONOTONIC)
      ready = remaining.positive? && (direction == :read ? IO.select([ @socket ], nil, nil, remaining) : IO.select(nil, [ @socket ], nil, remaining))
      raise Error, "#{@host} timed out" unless ready
    end
  end
end
