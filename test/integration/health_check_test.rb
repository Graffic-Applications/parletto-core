require "test_helper"

# The probe only runs on SQLite; bin/ci-pg runs these on PostgreSQL, where the
# same write works, so pin the adapter the controller sees
class HealthCheckTest < ActionDispatch::IntegrationTest
  setup { HealthController.reset }
  teardown { HealthController.reset }

  def get(...)
    with_adapter(@adapter || "sqlite3") { super }
  end

  test "up when the database can be written" do
    get "/up"

    assert_response :success
    assert_includes response.body, "green"
    assert_not_nil ActiveRecord::Base.connection_pool.internal_metadata[HealthController::PROBE_KEY]
  end

  test "503 when the database can't be written, with a pointer to the doctor" do
    log = capture_log do
      failing_write { get "/up" }
    end

    assert_response :service_unavailable
    assert_includes response.body, "red"
    assert_includes log, "Health check: the database can't be written (ActiveRecord::StatementInvalid: SQLite3::FullException: database or disk is full)"
    assert_includes log, "bin/rails parletto:doctor"
  end

  test "probes at most once every few seconds" do
    writes = 0
    metadata = ActiveRecord::Base.connection_pool.internal_metadata
    counting = ->(*) { writes += 1 }

    metadata.stub(:[]=, counting) do
      ActiveRecord::Base.connection_pool.stub(:internal_metadata, metadata) do
        3.times { get "/up" }
        assert_equal 1, writes

        travel_monotonic(HealthController::PROBE_TTL) { get "/up" }
        assert_equal 2, writes
      end
    end
  end

  test "recovers once the database can be written again" do
    failing_write { get "/up" }
    assert_response :service_unavailable

    travel_monotonic(HealthController::PROBE_TTL) { get "/up" }
    assert_response :success
  end

  test "PostgreSQL keeps the boot-only check" do
    @adapter = "postgresql"
    failing_write { get "/up" }

    assert_response :success
  end

  private

  def with_adapter(adapter, &)
    config = ActiveRecord::Base.connection_db_config
    pinned = ActiveRecord::DatabaseConfigurations::HashConfig.new(config.env_name, config.name, config.configuration_hash.merge(adapter: adapter))
    ActiveRecord::Base.stub(:connection_db_config, pinned, &)
  end

  def failing_write(&)
    metadata = ActiveRecord::Base.connection_pool.internal_metadata
    full = ->(*) { raise ActiveRecord::StatementInvalid, "SQLite3::FullException: database or disk is full" }
    metadata.stub(:[]=, full) do
      ActiveRecord::Base.connection_pool.stub(:internal_metadata, metadata, &)
    end
  end

  def travel_monotonic(seconds, &)
    now = Process.clock_gettime(Process::CLOCK_MONOTONIC) + seconds
    HealthController.stub(:monotonic_now, now, &)
  end

  def capture_log
    io = StringIO.new
    original = Rails.logger
    Rails.logger = ActiveSupport::Logger.new(io)
    yield
    io.string
  ensure
    Rails.logger = original
  end
end
