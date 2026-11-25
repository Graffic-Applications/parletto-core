require "test_helper"

# A Solid Cable write that fails (a full disk) drops its broadcasts. It is
# logged once, and when writes work again the open connections are closed so
# their reconnect catch-up fetches what they missed (PCORE-549). The insert is
# stubbed, so no cable database is needed.
class CableBroadcastRecoveryTest < ActiveSupport::TestCase
  FakeConnection = Struct.new(:closed_with) do
    def close(reason: nil, reconnect: true)
      self.closed_with = reason
    end
  end

  setup do
    @log = StringIO.new
    @batch = [ SolidCable::BatchedBroadcaster::Message.new(channel: "notifications:user", payload: "{}") ]
    @connections = [ FakeConnection.new, FakeConnection.new ]
  end

  teardown { CableBroadcastRecovery.failing = false }

  test "a failed write is logged once per streak and still raises" do
    2.times do
      assert_raises(ActiveRecord::StatementInvalid) { write(fail: true) }
    end

    assert_equal 1, @log.string.scan("Live updates could not be written").size
    assert_includes @log.string, "database or disk is full"
    assert @connections.none?(&:closed_with), "connections were closed while writes still fail"
  end

  test "the first write that works again reconnects the open connections, once" do
    assert_raises(ActiveRecord::StatementInvalid) { write(fail: true) }

    write
    assert_equal [ "server_restart" ] * 2, @connections.map(&:closed_with)
    assert_includes @log.string, "reconnecting 2 open connections"

    @connections.each { |connection| connection.closed_with = nil }
    write
    assert @connections.none?(&:closed_with)
  end

  test "writes that never failed leave connections alone" do
    write
    assert @connections.none?(&:closed_with)
    assert_empty @log.string
  end

  private

  def write(fail: false)
    insert_all = ->(*) { fail ? raise(ActiveRecord::StatementInvalid, "SQLite3::FullException: database or disk is full") : nil }
    Rails.stub(:logger, ActiveSupport::Logger.new(@log)) do
      ActionCable.server.stub(:connections, @connections) do
        SolidCable::Message.stub(:insert_all, insert_all) do
          SolidCable::Message.broadcast_batch(@batch)
        end
      end
    end
  end
end
