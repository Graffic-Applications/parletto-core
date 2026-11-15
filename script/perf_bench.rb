# Times the main endpoints against the organization script/perf_seed.rb makes
# (PCORE-436). Each request goes through the whole Rails stack in this process
# (ActionDispatch::Integration::Session), so the numbers leave out Puma and the
# network but include routing, middleware, the controller, SQL and JSON.
# Run it in production mode, as perf_seed.rb's header shows, after
# bin/rails assets:precompile (the HTML landing page needs the Vite manifest).
#
#   env $PERF_ENV bin/rails runner script/perf_bench.rb
#
# PERF_RUNS (default 20) timed runs per endpoint follow PERF_WARMUP (default 3)
# untimed ones. Prints a Markdown table: p50 and p95 in ms, and the SQL queries
# per request (cached ones in brackets). PERF_ONLY=search limits it to the
# endpoints whose label contains that text. PERF_SQL=1 prints each endpoint's
# slowest SQL statement and any statement it runs 3 or more times (an N+1).

db_path = ActiveRecord::Base.connection_db_config.database.to_s
abort "perf_bench: run it on the perf database (DATABASE_URL=sqlite3:storage/perf.sqlite3), got #{db_path.inspect}" unless File.basename(db_path).include?("perf")
org = Organization.find_by(slug: "perf-org") or abort "perf_bench: no perf-org; run script/perf_seed.rb first"

RUNS = Integer(ENV.fetch("PERF_RUNS", 20))
WARMUP = Integer(ENV.fetch("PERF_WARMUP", 3))
Rails.logger.level = :warn
ActiveRecord::Base.logger = nil

owner = User.find_by!(email: "perf1@example.test")
general, engineering = org.channels.where(name: %w[General engineering]).order(:id).to_a
latest = general.messages.in_channel_timeline.order(id: :desc).limit(50).pluck(:id)
middle = general.messages.order(:id).offset(general.messages.count / 2).pick(:id)
big_thread = general.messages.where(thread_root_id: nil).order(replies_count: :desc).first
dm = org.channels.direct_messages.joins(:channel_memberships).where(channel_memberships: { user_id: owner.id })
  .order(last_message_at: :desc).first

app = ActionDispatch::Integration::Session.new(Rails.application)
app.host! "localhost"
app.get "/login"
token = app.response.body[/name="csrf-token" content="([^"]+)"/, 1]
app.post "/login", params: { session: { email: owner.email, password: "perf-password-1" }, authenticity_token: token }
abort "perf_bench: sign-in failed (#{app.response.status})" unless app.response.redirect?
app.follow_redirect! while app.response.redirect?

ch = "/api/v1/channels"
ENDPOINTS = [
  [ "Sign-in landing (HTML shell)", "/" ],
  [ "Current user", "/api/v1/users/current" ],
  [ "Organizations", "/api/v1/organizations" ],
  [ "Dashboard (home)", "/api/v1/dashboard" ],
  [ "Sidebar: channel list", ch ],
  [ "Sidebar: DM list", "#{ch}/direct_messages" ],
  [ "Sidebar: sections", "/api/v1/sidebar_sections" ],
  [ "Unreads page", "/api/v1/unreads" ],
  [ "Unread threads", "/api/v1/threads/unread" ],
  [ "Threads page", "/api/v1/threads" ],
  [ "Mentions page", "/api/v1/mentions" ],
  [ "Channel open: channel (General, 20k)", "#{ch}/#{general.id}" ],
  [ "Channel open: latest messages (General)", "#{ch}/#{general.id}/messages" ],
  [ "Channel open: latest messages (engineering)", "#{ch}/#{engineering.id}/messages" ],
  [ "Scroll back: older page", "#{ch}/#{general.id}/messages?before_id=#{latest.last}" ],
  [ "Scroll back: page from mid-history", "#{ch}/#{general.id}/messages?before_id=#{middle}" ],
  [ "Jump to message (around)", "#{ch}/#{general.id}/messages?around=#{middle}" ],
  [ "Channel members (200)", "#{ch}/#{general.id}/members" ],
  [ "Channel pins", "#{ch}/#{general.id}/pins" ],
  [ "Thread open (#{big_thread.replies_count} replies)", "#{ch}/#{general.id}/messages/#{big_thread.id}/thread" ],
  [ "Thread read marker (mark_read)", "#{ch}/#{general.id}/messages/#{big_thread.id}/mark_read", :post ],
  # The channel read marker and the unread badges go over Action Cable
  [ "Channel read marker (cable mark_as_read)", :cable, ->(c) { c.perform_action("action" => "mark_as_read", "channel_id" => general.id) } ],
  [ "Unread counts (cable subscribe)", :cable, ->(c) { c.subscribe_to_channel } ],
  [ "DM open: latest messages", "#{ch}/#{dm.id}/messages" ],
  [ "DM picker: members", "#{ch}/dm_members" ],
  [ "Search: common term (deploy)", "/api/v1/messages/search?q=deploy" ],
  [ "Search: rare term", "/api/v1/messages/search?q=zanzibarite" ],
  [ "Search: no match", "/api/v1/messages/search?q=qqxqqz" ],
  [ "Search in channel: common term", "#{ch}/#{general.id}/messages/search?q=deploy" ],
  [ "Channel browser search", "#{ch}/search?q=channel" ],
  [ "People", "/api/v1/people" ],
  [ "Org members", "/api/v1/organizations/#{org.id}/members" ]
].select { |label, *| ENV["PERF_ONLY"].blank? || label.downcase.include?(ENV["PERF_ONLY"].downcase) }.freeze

def percentile(sorted, pct)
  sorted[((sorted.size - 1) * pct).round]
end

queries = cached = 0
slowest = nil
statements = Hash.new(0)
bench_thread = Thread.current
ActiveSupport::Notifications.subscribe("sql.active_record") do |event|
  # Solid Cable writes broadcasts from its own thread, whenever it gets to them
  next if Thread.current != bench_thread
  next if %w[SCHEMA TRANSACTION].include?(event.payload[:name])
  if event.payload[:cached]
    cached += 1
  else
    queries += 1
    slowest = [ event.duration, event.payload[:sql] ] if slowest.nil? || event.duration > slowest[0]
    statements[event.payload[:sql].squish.gsub(/\b\d+\b/, "N")] += 1
  end
end

puts "#{Message.count} messages, #{org.channels.non_direct.count} channels, #{org.users.count} people; " \
  "#{RUNS} runs after #{WARMUP} warm-up, #{Rails.env} on #{ActiveRecord::Base.connection.adapter_name}"
puts
puts "| Endpoint | Path | p50 ms | p95 ms | Queries | Bytes |"
puts "|---|---|---:|---:|---:|---:|"
require "action_cable/channel/test_case"
# Runs a cable action the way the server does for one connected client
cable = ActionCable::Channel::ConnectionStub.new(current_user: owner)
notifications = NotificationsChannel.new(cable, "perf")

# The read markers change the owner's read points; put them back after each
# endpoint so every row, and the next run, sees the seeded unreads
read_state = -> {
  [ ChannelMembership, ThreadParticipation ].to_h { |model|
    [ model, model.where(user_id: owner.id).pluck(:id, :last_read_at, :unread_count) ]
  }
}
seeded = read_state.()
restore_read_state = -> {
  read_state.().each do |model, rows|
    (seeded[model] - rows).each do |id, last_read_at, unread_count|
      model.where(id: id).update_all(last_read_at: last_read_at, unread_count: unread_count)
    end
  end
}

ENDPOINTS.each do |label, path, verb|
  request = if path == :cable
    -> { verb.(notifications) }
  else
    headers = path.start_with?("/api/") ? { "Accept" => "application/json" } : {}
    -> { app.public_send(verb || :get, path, headers: headers) }
  end
  WARMUP.times { request.() }
  status = path == :cable ? 200 : app.response.status
  times = []
  counts = []
  slow = []
  RUNS.times do
    queries = cached = 0
    slowest = nil
    statements.clear
    t =Process.clock_gettime(Process::CLOCK_MONOTONIC)
    request.()
    times << (Process.clock_gettime(Process::CLOCK_MONOTONIC) - t) * 1000
    counts << [ queries, cached ]
    slow << slowest if slowest
  end
  restore_read_state.() if verb
  times.sort!
  q, c = counts.last
  shown_path = path == :cable ? "cable: NotificationsChannel" : path.sub(/\?.*/) { |qs| qs.length > 30 ? "#{qs[0, 30]}…" : qs }
  puts format("| %s | `%s` | %.1f | %.1f | %d%s | %d |", label + (status == 200 ? "" : " (HTTP #{status})"),
    shown_path, percentile(times, 0.5), percentile(times, 0.95), q, c.positive? ? " (+#{c} cached)" : "", path == :cable ? cable.transmissions.last.to_json.bytesize : app.response.body.bytesize)
  next if ENV["PERF_SQL"].blank?
  if (worst = slow.max_by(&:first))
    puts "|  ↳ slowest SQL #{worst[0].round(1)} ms | `#{worst[1].squish.first(200)}` | | | | |"
  end
  # Statements run 3+ times in one request: likely N+1s
  statements.select { |_, n| n >= 3 }.each do |sql, n|
    puts "|  ↳ #{n}× | `#{sql.first(200)}` | | | | |"
  end
end
