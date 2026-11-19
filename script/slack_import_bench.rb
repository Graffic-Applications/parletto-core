# Does a large Slack import stall live chat? (PCORE-509) Imports a generated
# export (test/test_helpers/synthetic_slack_export.rb) with
# `parletto:import:slack` in a child process, and meanwhile posts a message and
# reads the channel through the API, over and over, from this one. Prints the
# import's wall time, peak RSS and longest transaction, and the p50, p95 and
# slowest send and read, with any errors, before and during the import.
#
# Run it in production mode on a database of its own, whose name holds
# "bench". SQLite starts from an empty file; PostgreSQL from a database
# db:prepare made (see perf_seed.rb's header for the PG recipe):
#
#   RAILS_ENV=production SECRET_KEY_BASE_DUMMY=1 DISABLE_SSL=true \
#     DATABASE_URL=sqlite3:$PWD/tmp/slack-bench-1.sqlite3 bin/rails runner script/slack_import_bench.rb
#
# BENCH_CHANNELS (20), BENCH_PER_CHANNEL (2500) and BENCH_MEMBERS (50) shape the
# export; it is written once to tmp/slack-bench-export-<shape> and reused.
# Each run needs a new database: a second import of the same export only finds
# what is already there.

if ENV["SLACK_IMPORT_BENCH_CHILD"]
  # The import, in its own process: what an operator runs, plus a note of each
  # outermost transaction's length (a savepoint's is inside its parent's)
  longest = 0.0
  transactions = 0
  ActiveSupport::Notifications.subscribe("transaction.active_record") do |event|
    next if event.payload[:connection].transaction_open?

    transactions += 1
    longest = [ longest, event.duration / 1000.0 ].max
  end
  Rails.logger.level = :warn
  started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  Rails.application.load_tasks
  Rake::Task["parletto:import:slack"].invoke(ENV.fetch("SLACK_IMPORT_BENCH_ORG"), ENV.fetch("SLACK_IMPORT_BENCH_EXPORT"))
  elapsed = Process.clock_gettime(Process::CLOCK_MONOTONIC) - started
  puts "BENCH_RESULT #{JSON.generate(seconds: elapsed, longest_transaction: longest, transactions: transactions)}"
  exit
end

require_relative "../test/test_helpers/synthetic_slack_export"
require "open3"

db = ActiveRecord::Base.connection_db_config.database.to_s
abort "slack_import_bench: run it on a database of its own whose name holds \"bench\", got #{db.inspect}" unless File.basename(db).include?("bench")
Rails.logger.level = :warn
ActiveRecord::Base.logger = nil
connection = ActiveRecord::Base.connection
if connection.table_exists?(:organizations)
  abort "slack_import_bench: #{db} already has an import in it; use a new database" if Organization.exists?(slug: "bench-org")
else
  # A new SQLite file (the spar hook blocks db:schema:load)
  ActiveRecord::Schema.verbose = false
  load Rails.root.join("db/schema.rb").to_s
end

shape = %w[BENCH_CHANNELS BENCH_PER_CHANNEL BENCH_MEMBERS].zip([ 20, 2500, 50 ]).map { |name, default| Integer(ENV.fetch(name, default)) }
export = Rails.root.join("tmp/slack-bench-export-#{shape.join("-")}")
unless export.join("channels.json").file?
  FileUtils.rm_rf(export)
  FileUtils.mkdir_p(export)
  SyntheticSlackExport.write(export.to_s, channels: shape[0], per_channel: shape[1], members: shape[2])
end
messages = shape[0] * shape[1]

password = "bench-password-1"
owner = User.create!(name: "Bench Owner", email: "bench-owner@example.test", password: password, password_confirmation: password)
org = Organization.create!(name: "Bench Org", slug: "bench-org")
org.organization_memberships.create!(user: owner, role: "owner")
general = org.channels.find_by("LOWER(name) = ?", "general") || org.channels.create!(name: "general", kind: :public_channel)
ChannelMembership.find_or_create_by!(channel: general, user: owner)

app = ActionDispatch::Integration::Session.new(Rails.application)
app.host! "localhost"
app.get "/login"
token = app.response.body[/name="csrf-token" content="([^"]+)"/, 1]
app.post "/login", params: { session: { email: owner.email, password: password }, authenticity_token: token }
abort "slack_import_bench: sign-in failed (#{app.response.status})" unless app.response.redirect?

# The exception behind a 500, if any: SQLite's "database is locked" shows as
# ActiveRecord::StatementTimeout
errors = Hash.new(0)
ActiveSupport::Notifications.subscribe("process_action.action_controller") do |event|
  errors[event.payload[:exception]&.first] += 1 if event.payload[:exception]
end

json = { "Accept" => "application/json" }
samples = Hash.new { |hash, key| hash[key] = [] }
statuses = Hash.new { |hash, key| hash[key] = Hash.new(0) }
time = lambda do |phase, label, &request|
  started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  status = begin
    request.call
    app.response.status
  rescue StandardError => e
    e.class.name
  end
  samples[[ phase, label ]] << Process.clock_gettime(Process::CLOCK_MONOTONIC) - started
  statuses[[ phase, label ]][status] += 1
end
round = lambda do |phase, i|
  time.(phase, "Send") { app.post "/api/v1/channels/#{general.id}/messages", params: { message: { content: "Bench #{phase} #{i}" } }, headers: json }
  time.(phase, "Read") { app.get "/api/v1/channels/#{general.id}/messages", headers: json }
end

50.times { |i| round.("before", i) }

env = ENV.to_h.merge("SLACK_IMPORT_BENCH_CHILD" => "1", "SLACK_IMPORT_BENCH_ORG" => org.slug, "SLACK_IMPORT_BENCH_EXPORT" => export.to_s)
# Peak RSS from time(1): -l on macOS (bytes), -v on Linux (kilobytes)
time_flag = RUBY_PLATFORM.include?("darwin") ? "-l" : "-v"
command = [ "/usr/bin/time", time_flag, Rails.root.join("bin/rails").to_s, "runner", __FILE__ ]
output = +""
status = nil
Open3.popen3(env, *command) do |stdin, stdout, stderr, wait|
  stdin.close
  readers = [ Thread.new { output << stdout.read }, Thread.new { output << stderr.read } ]
  i = 0
  round.("during", i += 1) while wait.alive?
  readers.each(&:join)
  status = wait.value
end
abort "slack_import_bench: the import failed (#{status}):\n#{output}" unless status.success?

result = JSON.parse(output[/^BENCH_RESULT (.*)$/, 1])
rss = if (bytes = output[/(\d+)\s+maximum resident set size/, 1])
  bytes.to_i / 1024.0 / 1024
elsif (kilobytes = output[/Maximum resident set size \(kbytes\): (\d+)/, 1])
  kilobytes.to_i / 1024.0
end

percentile = ->(values, p) { values.sort[((values.size - 1) * p).round] }
ms = ->(seconds) { (seconds * 1000).round }
puts "#{connection.adapter_name}, #{messages} messages in #{shape[0]} channels, #{shape[2]} members"
puts "Import: #{result["seconds"].round(1)} s, peak RSS #{rss&.round || "?"} MB, longest transaction " \
     "#{result["longest_transaction"].round(2)} s (#{result["transactions"]} transactions)"
puts output.lines.grep(/\AMessages:/).first
puts
puts "| | runs | p50 ms | p95 ms | max ms | over 1 s | responses |"
puts "|---|---|---|---|---|---|---|"
samples.each do |(phase, label), values|
  responses = statuses[[ phase, label ]].map { |code, count| "#{code} × #{count}" }.join(", ")
  puts "| #{label} #{phase} the import | #{values.size} | #{ms.(percentile.(values, 0.5))} | #{ms.(percentile.(values, 0.95))} | " \
       "#{ms.(values.max)} | #{values.count { |value| value > 1 }} | #{responses} |"
end
puts "\nErrors: #{errors.map { |name, count| "#{name} × #{count}" }.join(", ")}" if errors.any?
