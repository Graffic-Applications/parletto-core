# Solid Queue retries a process that can't start right away and forever: the
# fork supervisor replaces a dead worker, dispatcher or scheduler on its next
# check, a second later, and in Puma a supervisor that can't start stops Puma.
# On a full disk every SQLite connection fails, so that was a restart a second
# per process, each printing a full backtrace to a log on the same full disk,
# or a web server that went down with the job runner (PCORE-480).
#
# Here a process that fails to start is retried after 1 s, 2 s, 4 s, ... up to
# MAX_DELAY. The failure is logged once per streak, on one line, with a pointer
# to the doctor; each retry only gets a one-line "restarting in" note.
module SolidQueueRestartBackoff
  MAX_DELAY = 60
  # A fork that exits with an error sooner than this after it started is
  # retried with backoff; one that ran longer starts a new streak
  FAILED_BOOT_WINDOW = 30

  # Set in the supervisor around each fork, read in the forked process:
  # 1 for a fresh start, n for the nth try in a row of a failing process
  mattr_accessor :boot_attempt, default: 1
  # Set once the supervisor has started its processes: from then on a failure
  # is not a failed start, so it's not retried
  mattr_accessor :supervisor_started_processes, default: false

  class << self
    def delay_for(failures)
      [ 2**(failures - 1), MAX_DELAY ].min
    end

    def report_failure(kind, error, attempt)
      if attempt == 1
        SolidQueue.logger.error "Solid Queue #{kind} could not start: #{describe(error)}. " \
          "Retrying with a growing delay, up to #{MAX_DELAY} s; repeats are not logged. " \
          "If the disk is full, `bin/rails parletto:doctor` shows it on its Disk space line."
      end
    end

    def report_retry(kind, delay, attempt)
      SolidQueue.logger.info "Solid Queue #{kind} could not start; restarting in #{delay} s (attempt #{attempt})"
    end

    # The innermost cause names the actual problem: a write that hit a full disk
    # surfaces as "cannot rollback - no transaction is active" from the rollback
    def describe(error)
      root = error
      root = root.cause while root.cause
      message = "#{error.class}: #{error.message.lines.first&.strip}"
      message += " (caused by #{root.class}: #{root.message.lines.first&.strip})" unless root.equal?(error) || error.message.include?(root.message)
      message
    end
  end

  # Prepended to the processes the supervisor forks
  module ForkedProcess
    private
      def boot
        super
      rescue StandardError => error
        raise unless running_as_fork?

        SolidQueueRestartBackoff.report_failure(kind, error, SolidQueueRestartBackoff.boot_attempt)
        # No backtrace, and skip at-exit hooks like Solid Queue's own forks do
        exit!(1)
      end
  end

  # Prepended to SolidQueue::ForkSupervisor
  module ForkReplacement
    private
      def start_process(configured_process)
        if (delay = @restart_delay)
          @restart_delay = nil
          delayed_restarts << [ configured_process, monotonic_now + delay ]
          SolidQueueRestartBackoff.report_retry(configured_process.kind.to_s.titleize, delay, boot_failures[configured_process] + 1)
          return
        end

        started_pids = process_instances.keys
        SolidQueueRestartBackoff.boot_attempt = boot_failures.fetch(configured_process, 0) + 1
        super.tap do
          (process_instances.keys - started_pids).each { |pid| fork_started_at[pid] = monotonic_now }
        end
      ensure
        SolidQueueRestartBackoff.boot_attempt = 1
      end

      def replace_fork(pid, status)
        started_at = fork_started_at.delete(pid)

        if (configured_process = configured_processes[pid])
          if started_at && !status.success? && monotonic_now - started_at < FAILED_BOOT_WINDOW
            boot_failures[configured_process] = boot_failures.fetch(configured_process, 0) + 1
            @restart_delay = SolidQueueRestartBackoff.delay_for(boot_failures[configured_process])
          else
            boot_failures.delete(configured_process)
          end
        end

        super
      ensure
        @restart_delay = nil
      end

      def check_and_replace_terminated_processes
        super

        due, @delayed_restarts = delayed_restarts.partition { |_, at| at <= monotonic_now }
        due.each { |configured_process, _| start_process(configured_process) }
      end

      # Configured processes are structs: two workers with the same options are
      # equal, so count failures per object
      def boot_failures
        @boot_failures ||= {}.compare_by_identity
      end

      def delayed_restarts
        @delayed_restarts ||= []
      end

      def fork_started_at
        @fork_started_at ||= {}
      end

      def monotonic_now
        SolidQueue::Timer.monotonic_time_now
      end
  end

  # Prepended to SolidQueue::Supervisor: undo a failed boot so the next try
  # starts clean
  module SupervisorBoot
    private
      def boot
        super
      rescue StandardError
        stop_heartbeat
        begin
          deregister
        rescue StandardError
          # Pruned once the database is back
        end
        delete_pidfile
        restore_default_signal_handlers if standalone?
        raise
      end

      def start_processes
        SolidQueueRestartBackoff.supervisor_started_processes = true
        super
      end
  end

  # Prepended to SolidQueue::Supervisor's class: Puma's plugin and bin/jobs
  # start the supervisor in a process of its own, so it waits there
  module SupervisorStart
    def start(**options)
      return super unless (options[:mode] || :fork).to_s == "fork"

      failures = 0
      begin
        super
      rescue StandardError => error
        raise if SolidQueueRestartBackoff.supervisor_started_processes

        failures += 1
        SolidQueueRestartBackoff.report_failure("Supervisor", error, failures)
        delay = SolidQueueRestartBackoff.delay_for(failures)
        SolidQueueRestartBackoff.report_retry("Supervisor", delay, failures + 1)
        begin
          sleep delay
        rescue SignalException
          # Asked to stop (Puma shutting down) while waiting to retry
          return
        end
        retry
      end
    end
  end
end

ActiveSupport.on_load(:solid_queue) do
  SolidQueue::Supervisor.singleton_class.prepend(SolidQueueRestartBackoff::SupervisorStart)
  SolidQueue::Supervisor.prepend(SolidQueueRestartBackoff::SupervisorBoot)
  SolidQueue::ForkSupervisor.prepend(SolidQueueRestartBackoff::ForkReplacement)
  [ SolidQueue::Worker, SolidQueue::Dispatcher, SolidQueue::Scheduler ].each do |process|
    process.prepend(SolidQueueRestartBackoff::ForkedProcess)
  end
end
