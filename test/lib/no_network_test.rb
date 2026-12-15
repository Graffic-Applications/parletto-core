require "test_helper"

class NoNetworkTest < ActiveSupport::TestCase
  test "a connection to a host that is not local fails the test before it connects" do
    TCPSocket.stub(:open, ->(*) { flunk "connected" }) do
      error = assert_raises(Minitest::Assertion) { Net::HTTP.get(URI("https://api.github.com/repos/x/y")) }
      assert_equal "api.github.com:443 reached from a test: stub Net::HTTP.start or the service", error.message
    end
  end

  test "a host pinned to a public address fails even under a local name" do
    http = Net::HTTP.new("localhost", 80)
    http.ipaddr = "203.0.113.7"
    assert_raises(Minitest::Assertion) { http.start { } }
  end

  test "local hosts are let through" do
    TCPSocket.stub(:open, ->(*) { raise Errno::ECONNREFUSED }) do
      %w[ 127.0.0.1 ::1 localhost 0.0.0.0 ].each do |host|
        assert_raises(Errno::ECONNREFUSED, host) { Net::HTTP.get(host, "/", 9) }
      end
    end
  end
end
