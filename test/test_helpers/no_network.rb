require "net/http"

# Fails any test that opens a Net::HTTP connection to a host other than this
# machine (PCORE-623). Unstubbed calls to GitHub went unnoticed for months and
# turned red the day a new release came out (PCORE-622); this makes the next
# one fail on the pull request that adds it. Local addresses stay open for the
# system tests' app server and chromedriver. A Minitest::Assertion, like flunk,
# because lib code (Doctor#check_version, SafeHttpFetcher, NativePush::Fcm)
# rescues StandardError and would hide it. Raised before super, so nothing
# connects.
module NoNetwork
  LOCAL_HOSTS = %w[ 127.0.0.1 ::1 localhost 0.0.0.0 ].freeze

  def self.local?(host)
    hosts = LOCAL_HOSTS
    hosts += [ Capybara.server_host, URI(Capybara.app_host.to_s).host ] if defined?(Capybara)
    hosts.include?(host.to_s.delete_prefix("[").delete_suffix("]"))
  end

  private def connect
    unless NoNetwork.local?(conn_address) # the pinned ipaddr, else the host
      raise Minitest::Assertion, "#{address}:#{port} reached from a test: stub Net::HTTP.start or the service"
    end
    super
  end
end
Net::HTTP.prepend(NoNetwork)
