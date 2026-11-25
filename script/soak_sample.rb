# Dev only: one measurement row for the soak drill (PCORE-551), appended to a
# CSV. Runs on the host, next to the scratch install that script/soak_load.rb
# loads, and reads everything from outside: the cgroup and /proc in the web
# container, the SQLite files with the sqlite3 command line (a rails runner
# would count against the container's memory), and the docker logs of the
# web and load containers since the previous row.
#
#   ruby script/soak_sample.rb soak.csv [web container] [load container prefix]

Encoding.default_external = Encoding::UTF_8
require "csv"
require "json"
require "open3"
require "time"

csv_path = ARGV.fetch(0)
WEB = ARGV.fetch(1, "pcore551-web-1")
LOAD = ARGV.fetch(2, "pcore551")
STORAGE = "/rails/storage".freeze

def sh(*cmd)
  out, = Open3.capture2e(*cmd)
  out = out.force_encoding(Encoding::UTF_8).scrub
  out
end

def web(script) = sh("docker", "exec", WEB, "sh", "-c", script)
def sql(db, query) = web(%(sqlite3 #{STORAGE}/#{db}.sqlite3 "#{query}")).strip
def p95(values) = values.empty? ? nil : values.sort[(values.size * 0.95).ceil - 1].round(3)

previous = File.exist?(csv_path) ? CSV.read(csv_path, headers: true).to_a.last : nil
since = previous ? previous[0] : (Time.now.utc - 600).iso8601
row = { "time" => Time.now.utc.iso8601 }

# Memory: the container's cgroup and every process in it
cgroup = web("cd /sys/fs/cgroup && cat memory.current memory.peak memory.swap.current && grep -E '^(anon|file) ' memory.stat && grep oom_kill memory.events").split
row["mem_current_mb"] = cgroup[0].to_i / 1_048_576
row["mem_peak_mb"] = cgroup[1].to_i / 1_048_576
row["swap_mb"] = cgroup[2].to_i / 1_048_576
row["anon_mb"] = cgroup[4].to_i / 1_048_576
row["file_mb"] = cgroup[6].to_i / 1_048_576
row["oom_kills"] = cgroup[8].to_i
procs = web(%(for p in /proc/[0-9]*; do printf '%s\\t%s\\n' "$(tr '\\0' ' ' < $p/cmdline | cut -c1-40)" "$(awk '/VmRSS/ {print $2}' $p/status)"; done)).lines.map { |l| l.chomp.split("\t") }
rss = ->(pattern) { procs.select { |name, _| name.to_s.match?(pattern) }.sum { |_, kb| kb.to_i } / 1024 }
row["puma_rss_mb"] = rss.(/\Apuma/)
row["queue_rss_mb"] = rss.(/solid-queue/)
row["app_rss_mb"] = rss.(/\A(puma|solid-queue|.*thrust)/)

# Solid Queue: depth, oldest ready job, failures, the recurring tasks still ticking
row["queue_ready"] = sql("production_queue", "SELECT COUNT(*) FROM solid_queue_ready_executions").to_i
row["queue_oldest_ready_s"] = sql("production_queue", "SELECT COALESCE(CAST(strftime('%s','now') - strftime('%s', MIN(created_at)) AS INT), 0) FROM solid_queue_ready_executions").to_i
row["queue_scheduled"] = sql("production_queue", "SELECT COUNT(*) FROM solid_queue_scheduled_executions").to_i
row["queue_failed"] = sql("production_queue", "SELECT COUNT(*) FROM solid_queue_failed_executions").to_i
row["queue_jobs_rows"] = sql("production_queue", "SELECT COUNT(*) FROM solid_queue_jobs").to_i
row["recurring_last_s"] = sql("production_queue", "SELECT CAST(strftime('%s','now') - strftime('%s', MAX(run_at)) AS INT) FROM solid_queue_recurring_executions").to_i
row["cable_rows"] = sql("production_cable", "SELECT COUNT(*) FROM solid_cable_messages").to_i
row["cache_rows"] = sql("production_cache", "SELECT COUNT(*) FROM solid_cache_entries").to_i
row["sessions"] = sql("production", "SELECT COUNT(*) FROM sessions").to_i
row["messages"] = sql("production", "SELECT COUNT(*) FROM messages").to_i
row["blobs"] = sql("production", "SELECT COUNT(*) FROM active_storage_blobs").to_i

# Disk: WALs, databases, uploads, log, tmp, and the container's docker log
sizes = web("cd #{STORAGE} && for f in *.sqlite3 *.sqlite3-wal; do [ -f \"$f\" ] && echo \"$f $(stat -c %s \"$f\")\"; done").lines.to_h { |l| l.split.then { |f, s| [ f, s.to_i ] } }
%w[production production_queue production_cable production_cache].each { |db| row["wal_#{db.delete_prefix("production").delete_prefix("_").then { |s| s.empty? ? "main" : s }}_kb"] = sizes["#{db}.sqlite3-wal"].to_i / 1024 }
row["db_mb"] = sizes.values.sum / 1_048_576
du = ->(path) { web("du -sk #{path} 2>/dev/null | cut -f1").to_i / 1024 }
row["uploads_mb"] = web("du -sk --exclude='*.sqlite3*' #{STORAGE} | cut -f1").to_i / 1024
row["log_mb"] = du.("/rails/log")
row["tmp_mb"] = du.("/rails/tmp")
id = sh("docker", "inspect", "-f", "{{.Id}}", WEB).strip
row["docker_log_mb"] = (sh("docker", "run", "--rm", "-v", "/var/lib/docker/containers:/c:ro", "alpine", "du", "-k", "/c/#{id}/#{id}-json.log").to_i / 1024.0).round(1)
row["disk_free_mb"] = web("df -k #{STORAGE} | awk 'NR==2 {print $4}'").to_i / 1024

# Cable: sockets open at Thruster (port 80) vs the clients that say they're alive
tcp = web("cat /proc/net/tcp /proc/net/tcp6").lines.map(&:split)
row["tcp80_established"] = tcp.count { |f| f[1].to_s.end_with?(":0050") && f[3] == "01" }
load_log = sh("docker", "logs", "--since", since, "#{LOAD}-clients")
bot_log = sh("docker", "logs", "--since", since, "#{LOAD}-bots")
stat = load_log.lines.grep(/ STAT /).last.to_s
row["clients_alive"] = stat[%r{alive=(\d+/\d+)}, 1]
row["blip_alive"] = stat[/blip=(\d)/, 1]
row["client_reconnects"] = stat[/ reconnects=(\d+)/, 1]
row["blip_reconnects"] = stat[/blip_reconnects=(\d+)/, 1]
lat = ->(log, kind) { log.scan(/ LAT #{kind} ([\d.]+)/).flatten.map(&:to_f) }
row["posts"] = lat.(load_log, "post").size + lat.(load_log, "reply").size + lat.(bot_log, "bot").size
row["p95_post_s"] = p95(lat.(load_log, "post") + lat.(load_log, "reply"))
row["p95_bot_s"] = p95(lat.(bot_log, "bot"))
row["p95_deliver_s"] = p95(lat.(load_log, "deliver"))
row["p95_search_s"] = p95(lat.(load_log, "search"))
row["p95_upload_s"] = p95(lat.(load_log, "upload"))
row["uploads"] = lat.(load_log, "upload").size
row["client_http_errors"] = (load_log + bot_log).lines.grep(/ HTTP (ERR|[45]\d\d) /).size

# The app's log: 5xx answers and lines that report a failure
web_log = sh("docker", "logs", "--since", since, WEB)
row["http_5xx"] = web_log.scan(/"status":5\d\d/).size
failures = web_log.lines.reject { |l| l.start_with?("{") }.grep(/error|exception|failed|fatal|refused|timeout/i)
row["push_failed_lines"] = failures.grep(/WebPushJob: push to subscription \d+ failed/).size
others = failures.grep_v(/WebPushJob: push to subscription \d+ failed/)
row["error_lines"] = others.size
File.open(File.join(File.dirname(csv_path), "errors.log"), "a") { |f| others.each { |l| f.puts("#{row["time"]} #{l.chomp[0, 400]}") } }

write_header = !File.exist?(csv_path)
CSV.open(csv_path, "a") do |out|
  out << row.keys if write_header
  out << row.values
end
puts row.map { |k, v| "#{k}=#{v}" }.join(" ")
