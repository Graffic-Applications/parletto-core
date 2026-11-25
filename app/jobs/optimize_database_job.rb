# Keeps SQLite's query planner statistics (sqlite_stat1) current. Without
# them SQLite guesses, and nothing else ever runs ANALYZE: in the PCORE-551
# soak it read every message on the server through
# index_messages_on_deleted_at for each post's unread mention counts and each
# Threads badge refetch, 0.8 s at 40,000 messages and growing with the
# history, against 14 ms once analyzed. PRAGMA optimize analyzes only the
# tables that need it, with SQLite's own limit on how much it reads, so the
# hourly run is cheap. PostgreSQL keeps its statistics itself.
#
# Scheduled in config/recurring.yml.
class OptimizeDatabaseJob < ApplicationJob
  queue_as :default

  def perform
    connection = ActiveRecord::Base.connection
    return unless connection.adapter_name == "SQLite"

    # 0x10000: every table, not only those this connection has queried
    connection.execute("PRAGMA optimize=0x10002")
  end
end
