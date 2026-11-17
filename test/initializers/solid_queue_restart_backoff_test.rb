require "test_helper"

class SolidQueueRestartBackoffTest < ActiveSupport::TestCase
  # Stands in for a forked worker: start returns a pid instead of forking
  class FakeProcess
    attr_reader :name, :boot_attempt

    attr_writer :mode

    def initialize(pid)
      @pid = pid
      @name = "worker-#{pid}"
    end

    def supervised_by(_) = nil
    def mark_as_reaped = nil
    def boot_timed_out? = false

    def start
      @boot_attempt = SolidQueueRestartBackoff.boot_attempt
      @pid
    end
  end

  FAILED = ::Process.wait2(spawn("exit 1")).last
  CLEAN = ::Process.wait2(spawn("exit 0")).last

  setup do
    @now = 1000.0
    @next_pid = 100
    @forks = []
    @log = StringIO.new
    @logger = SolidQueue.logger
    SolidQueue.logger = ActiveSupport::Logger.new(@log)

    @supervisor = SolidQueue::ForkSupervisor.new(SolidQueue::Configuration.new(skip_recurring: true))
    @worker = SolidQueue::Configuration::Process.new(:worker, {})
    @worker.define_singleton_method(:instantiate) { @spawn.call }
    @worker.instance_variable_set(:@spawn, -> { FakeProcess.new(@next_pid += 1).tap { |fork| @forks << fork } })
  end

  teardown do
    SolidQueue.logger = @logger
    SolidQueueRestartBackoff.boot_attempt = 1
    SolidQueueRestartBackoff.supervisor_started_processes = false
  end

  test "a fork that dies right after starting is restarted after 1 s, 2 s, 4 s, up to 60 s" do
    start_worker

    delays = 8.times.map do
      die(after: 1, status: FAILED)
      wait_for_restart
    end

    assert_equal [ 1, 2, 4, 8, 16, 32, 60, 60 ], delays
    assert_includes @log.string, "Solid Queue Worker could not start; restarting in 60 s (attempt 9)"
  end

  test "the forked process knows which attempt it is, so only the first logs the error" do
    start_worker
    die(after: 1, status: FAILED)
    wait_for_restart
    die(after: 1, status: FAILED)
    wait_for_restart

    assert_equal [ 1, 2, 3 ], @forks.map(&:boot_attempt)
    assert_equal 1, SolidQueueRestartBackoff.boot_attempt
  end

  test "a fork that ran for a while is replaced at once and starts a new streak" do
    start_worker
    die(after: 1, status: FAILED)
    wait_for_restart

    die(after: 600, status: FAILED)
    assert_equal 3, @forks.size, "replaced without a delay"

    assert_equal 1, @forks.last.boot_attempt

    die(after: 1, status: FAILED)
    assert_equal 1, wait_for_restart
  end

  test "a fork that exits cleanly is replaced at once" do
    start_worker
    die(after: 1, status: CLEAN)

    assert_equal 2, @forks.size
  end

  test "a worker that can't boot in a fork logs one line on its first attempt and exits without a backtrace" do
    assert_equal 1, boot_failing_worker(attempt: 2)
    assert_not_includes @log.string, "could not start"

    assert_equal 1, boot_failing_worker(attempt: 1)
    line = @log.string.lines.grep(/could not start/).sole
    assert_includes line, "Solid Queue Worker could not start: ActiveRecord::StatementInvalid: SQLite3::SQLException: cannot rollback " \
      "- no transaction is active (caused by SQLite3::FullException: database or disk is full)"
    assert_includes line, "bin/rails parletto:doctor"
    assert_not_includes @log.string, ".rb:", "no backtrace"
  end

  test "a worker that isn't forked raises as before" do
    worker = SolidQueue::Worker.new(queues: "*")
    worker.mode = :async
    worker.define_singleton_method(:register) { raise "disk I/O error" }

    assert_raises(RuntimeError) { worker.send(:boot) }
  end

  test "a supervisor that can't start waits and retries instead of exiting" do
    attempts = 0
    configuration = SolidQueue::Configuration.new(skip_recurring: true)
    started = Struct.new(:start).new
    sleeps = []
    # Reading the recurring tasks is the first thing that needs the database
    configuring = ->(**) { (attempts += 1) < 3 ? raise(ActiveRecord::StatementInvalid, "unable to open database file") : configuration }

    result = SolidQueue::Configuration.stub(:new, configuring) do
      SolidQueue::ForkSupervisor.stub(:new, started) do
        SolidQueue::Supervisor.stub(:sleep, ->(delay) { sleeps << delay }) do
          SolidQueue::Supervisor.start(mode: :fork)
        end
      end
    end

    assert_same started, result
    assert_equal [ 1, 2 ], sleeps
    assert_equal 1, @log.string.scan("Solid Queue Supervisor could not start: ").size
  end

  test "a supervisor asked to stop while waiting to retry returns" do
    configuring = ->(**) { raise ActiveRecord::StatementInvalid, "unable to open database file" }

    result = SolidQueue::Configuration.stub(:new, configuring) do
      SolidQueue::Supervisor.stub(:sleep, ->(_) { raise Interrupt }) do
        SolidQueue::Supervisor.start(mode: :fork)
      end
    end

    assert_nil result
  end

  test "a supervisor that fails after starting its processes raises" do
    SolidQueueRestartBackoff.supervisor_started_processes = true
    configuring = ->(**) { raise ActiveRecord::StatementInvalid, "disk I/O error" }

    SolidQueue::Configuration.stub(:new, configuring) do
      assert_raises(ActiveRecord::StatementInvalid) { SolidQueue::Supervisor.start(mode: :fork) }
    end
  end

  private

  def start_worker
    SolidQueue::Timer.stub(:monotonic_time_now, -> { @now }) do
      @supervisor.send(:start_process, @worker)
    end
  end

  def die(after:, status:)
    @now += after
    pid = @supervisor.send(:process_instances).keys.last
    SolidQueue::Timer.stub(:monotonic_time_now, -> { @now }) do
      @supervisor.send(:replace_fork, pid, status)
    end
  end

  # Ticks the supervisor's 1 s check until the worker is started again,
  # and returns how long that took
  def wait_for_restart
    forks = @forks.size
    waited = 0
    ::Process.stub(:waitpid2, nil) do
      SolidQueue::Timer.stub(:monotonic_time_now, -> { @now }) do
        until @forks.size > forks
          raise "never restarted" if waited > 120
          @now += 1
          waited += 1
          @supervisor.send(:check_and_replace_terminated_processes)
        end
      end
    end
    waited
  end

  def boot_failing_worker(attempt:)
    @log.truncate(0)
    @log.rewind
    worker = SolidQueue::Worker.new(queues: "*")
    worker.mode = :fork
    worker.define_singleton_method(:register) do
      raise SQLite3::FullException, "database or disk is full"
    rescue SQLite3::FullException
      begin
        raise SQLite3::SQLException, "cannot rollback - no transaction is active"
      rescue SQLite3::SQLException => error
        raise ActiveRecord::StatementInvalid, "SQLite3::SQLException: #{error.message}"
      end
    end
    worker.define_singleton_method(:set_procline) { }
    worker.define_singleton_method(:exit!) { |code| throw :exited, code }

    SolidQueueRestartBackoff.boot_attempt = attempt
    catch(:exited) { worker.send(:boot) }
  ensure
    SolidQueueRestartBackoff.boot_attempt = 1
  end
end
