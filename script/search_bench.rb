# Search at scale (PCORE-515): latency, correctness, permissions and writer
# blocking for message search, against the organization script/perf_seed.rb
# makes. Seed it with 50k messages (channels, private channels, DMs, threads):
#
#   export PERF_ENV="RAILS_ENV=production SECRET_KEY_BASE_DUMMY=1 DISABLE_SSL=true DATABASE_URL=sqlite3:storage/perf-search.sqlite3"
#   env $PERF_ENV bin/rails db:prepare
#   env $PERF_ENV PERF_MESSAGES=50000 bin/rails runner script/perf_seed.rb
#   env $PERF_ENV RAILS_MAX_THREADS=8 bin/rails runner script/search_bench.rb
#
# For PostgreSQL see perf_seed.rb's header and the PG recipe in
# perf_bench.rb's notes; the database name must hold "perf". The first run
# adds what perf_seed doesn't make, each with a word of its own: a private
# channel and a DM the owner isn't in (with thread replies), a public channel
# the owner never joined, one they left, an archived one they left, an
# archived one they are still in, a second organization the owner belongs to,
# a thread reply, a DM of the owner's, an edited message and a deleted one.
# The edit, deletion and leaving go through the API.
#
# Then, through the whole Rails stack in this process (as perf_bench.rb):
# 1. Correctness and permissions: each word is found by exactly who should
#    find it (the owner, a typical member, a DM's other person), thread replies
#    carry their root, edited text is found by its new words only, and paging a
#    common term matches a plain SQL reference row for row. Every result of
#    every timed query is also checked against the user's channels.
# 2. Latency: for each query, one cold run (on a new database connection; the
#    OS page cache and PostgreSQL's shared buffers stay warm), then
#    BENCH_WARMUP (3) untimed and BENCH_RUNS (20) timed ones: p50 and p95 of
#    the request and of its SQL. Then the same with a thread sending a message
#    every 50 ms, as a second Puma thread would.
# 3. Writer blocking: sends to a small channel for BENCH_SECONDS (10), first
#    alone, then next to BENCH_SEARCHERS (2) threads searching the heaviest
#    queries back to back (one Puma process of 3 threads, as in production),
#    then next to as many searcher processes (no shared GVL). Prints send
#    p50, p95, slowest and errors, and the searches done.
#
# Exits 1 if any correctness or permission check fails. Sign-ins use a made-up
# client IP each, so reruns stay clear of the login rate limit.

db_path = ActiveRecord::Base.connection_db_config.database.to_s
abort "search_bench: run it on a perf database (a name holding \"perf\"), got #{db_path.inspect}" unless File.basename(db_path).include?("perf")
org = Organization.find_by(slug: "perf-org") or abort "search_bench: no perf-org; run script/perf_seed.rb first"

Rails.logger.level = :warn
ActiveRecord::Base.logger = nil
RUNS = Integer(ENV.fetch("BENCH_RUNS", 20))
WARMUP = Integer(ENV.fetch("BENCH_WARMUP", 3))
SECONDS = Float(ENV.fetch("BENCH_SECONDS", 10))
SEARCHERS = Integer(ENV.fetch("BENCH_SEARCHERS", 2))
PASSWORD = "perf-password-1"
pg = ActiveRecord::Base.connection.adapter_name.match?(/postg/i)

def clock = Process.clock_gettime(Process::CLOCK_MONOTONIC)

# Waits without sleeping: a request right after a nap runs on a cold CPU, up
# to twice as slow (perf_bench.rb)
def spin(seconds)
  deadline = clock + seconds
  Thread.pass while clock < deadline
end

def percentile(sorted, pct)
  return 0 if sorted.empty?

  sorted[((sorted.size - 1) * pct).round]
end

def sign_in(email)
  app = ActionDispatch::Integration::Session.new(Rails.application)
  app.host! "localhost"
  ip = "10.#{rand(256)}.#{rand(256)}.#{rand(1..254)}"
  app.get "/login", env: { "REMOTE_ADDR" => ip }
  token = app.response.body[/name="csrf-token" content="([^"]+)"/, 1]
  app.post "/login", params: { session: { email: email, password: PASSWORD }, authenticity_token: token },
    env: { "REMOTE_ADDR" => ip }
  app.follow_redirect! while app.response.redirect?
  # A rate-limited sign-in redirects too
  app.get "/api/v1/users/current", headers: { "Accept" => "application/json" }
  abort "search_bench: sign-in as #{email} failed (#{app.response.status})" unless app.response.successful?
  app
end

JSON_HEADERS = { "Accept" => "application/json" }.freeze

def get_json(app, path)
  app.get path, headers: JSON_HEADERS
  [ app.response.status, (JSON.parse(app.response.body) rescue {}) ]
end

def search_path(query, before: nil)
  "/api/v1/messages/search?#{{ q: query, before: before }.compact.to_query}"
end

# The heaviest searches, which the searcher threads and processes repeat
HEAVY = [ "a", "deploy", "from:perf release", "in:#engineering deploy", "fix test" ].freeze

# A searcher or sender child process: loops until its stop file appears,
# then prints its timings
if (mode = ENV["SEARCH_BENCH_CHILD"])
  app = sign_in(ENV.fetch("SEARCH_BENCH_EMAIL"))
  channel_id = ENV["SEARCH_BENCH_CHANNEL"]
  stop = ENV.fetch("SEARCH_BENCH_STOP")
  puts "READY"
  $stdout.flush
  times = []
  errors = 0
  i = 0
  until File.exist?(stop)
    t = clock
    if mode == "send"
      app.post "/api/v1/channels/#{channel_id}/messages", params: { message: { content: "Search bench send #{i}" } }, headers: JSON_HEADERS
      spin(0.05)
    else
      app.get search_path(HEAVY[i % HEAVY.size]), headers: JSON_HEADERS
    end
    errors += 1 unless app.response.successful?
    times << (clock - t) * 1000 if mode != "send"
    i += 1
  end
  puts "RESULT #{JSON.generate(count: i, errors: errors, times: times)}"
  exit
end

owner = User.find_by!(email: "perf1@example.test")
general, engineering = org.channels.where(name: %w[General engineering]).order(:id).to_a
fixtures = org.channels.find_by(name: "sb-sends")
# A typical member, in fewer channels than the owner (who is in two thirds),
# and four more people. The first run picks them and keeps their ids in
# sb-sends's description, since its own memberships change the counts.
cast = if fixtures
  JSON.parse(fixtures.description).then { |ids| [ User.find(ids["typical"]), User.find(ids["others"]).sort_by(&:id) ] }
else
  typical = org.users.where.not(id: owner.id).min_by { |user| (user.channel_memberships.count - 20).abs }
  [ typical, org.users.where.not(id: [ owner.id, typical.id ]).order(:id).limit(4).to_a ]
end
typical, others = cast
# Who the searcher threads and processes sign in as: each once per run, clear
# of the cast and of the 10-a-person login rate limit
searchers = org.users.where.not(id: [ owner.id, typical.id ] + others.map(&:id)).order(:id).offset(10).limit(SEARCHERS * 2).to_a
# perf_seed inserts explicit ids, so PG's sequences still start at 1
if pg
  ActiveRecord::Base.connection.tables.each { |table| ActiveRecord::Base.connection.reset_pk_sequence!(table) }
end

# What perf_seed doesn't make, once: each word in exactly one message
WORDS = %w[qqprivroot qqprivreply qqdmroot qqdmreply qqunjoined qqleftpub qqarchleft qqarchmine qqotherorg
  qqthreadreply qqowndm qqoldword qqnewword qqgone].freeze
unless fixtures
  puts "Adding the search bench's channels and messages…"
  post = ->(channel, user, text, root: nil) {
    Message.create!(channel: channel, user: user, content: "<div>Search bench #{text} notes</div>", thread_root_id: root&.id)
  }
  channel = ->(name, kind, members, **attrs) {
    org.channels.create!(name: name, kind: kind, created_by: members.first, **attrs).tap do |c|
      members.each { |user| c.channel_memberships.find_or_create_by!(user: user) }
    end
  }
  private_channel = channel.("sb-private", :private_channel, [ others[0], others[1], typical ])
  root = post.(private_channel, others[0], "qqprivroot")
  post.(private_channel, others[1], "qqprivreply", root: root)
  dm = org.channels.create!(kind: :dm)
  [ others[0], others[1] ].each { |user| dm.channel_memberships.create!(user: user) }
  root = post.(dm, others[0], "qqdmroot")
  post.(dm, others[1], "qqdmreply", root: root)
  post.(channel.("sb-unjoined", :public_channel, [ others[2], typical ]), others[2], "qqunjoined")
  left = channel.("sb-left", :public_channel, [ others[2], owner, typical ])
  post.(left, others[2], "qqleftpub")
  left_archived = channel.("sb-left-archived", :public_channel, [ others[2], owner, typical ])
  post.(left_archived, others[2], "qqarchleft")
  archived = channel.("sb-archived", :public_channel, [ others[2], owner, typical ])
  post.(archived, others[2], "qqarchmine")
  other_org = Organization.create!(name: "Search Bench Other", slug: "search-bench-other")
  [ owner, typical ].each { |user| other_org.organization_memberships.create!(user: user, role: "member") }
  other_channel = other_org.channels.create!(name: "elsewhere", kind: :public_channel, created_by: owner)
  [ owner, typical ].each { |user| other_channel.channel_memberships.find_or_create_by!(user: user) }
  post.(other_channel, owner, "qqotherorg")
  root = engineering.messages.where(thread_root_id: nil).order(id: :desc).first
  post.(engineering, others[3], "qqthreadreply", root: root)
  owner_dm = org.channels.create!(kind: :dm)
  [ owner, others[0] ].each { |user| owner_dm.channel_memberships.create!(user: user) }
  post.(owner_dm, others[0], "qqowndm")
  sends = channel.("sb-sends", :public_channel, [ owner ] + others,
    description: JSON.generate(typical: typical.id, others: others.map(&:id)))

  # The edit, deletion and leaving go through the API, as a person's would
  app = sign_in(owner.email)
  ch = "/api/v1/channels"
  app.post "#{ch}/#{sends.id}/messages", params: { message: { content: "Search bench qqoldword notes" } }, headers: JSON_HEADERS
  edited = JSON.parse(app.response.body).dig("message", "id")
  app.patch "#{ch}/#{sends.id}/messages/#{edited}", params: { message: { content: "Search bench qqnewword notes" } }, headers: JSON_HEADERS
  abort "search_bench: edit failed (#{app.response.status})" unless app.response.successful?
  app.post "#{ch}/#{sends.id}/messages", params: { message: { content: "Search bench qqgone notes" } }, headers: JSON_HEADERS
  gone = JSON.parse(app.response.body).dig("message", "id")
  app.delete "#{ch}/#{sends.id}/messages/#{gone}", headers: JSON_HEADERS
  abort "search_bench: delete failed (#{app.response.status})" unless app.response.successful?
  [ left, left_archived ].each do |c|
    app.delete "#{ch}/#{c.id}/leave", headers: JSON_HEADERS
    abort "search_bench: leaving #{c.name} failed (#{app.response.status})" unless app.response.successful?
  end
  [ left_archived, archived ].each { |c| c.update!(archived_at: Time.current) }
  fixtures = sends
end
sends_channel = fixtures

failures = []
check = ->(ok, label) {
  failures << label unless ok
  puts "#{ok ? "PASS" : "FAIL"} #{label}"
}

owner_app = sign_in(owner.email)
typical_app = sign_in(typical.email)
dm_app = sign_in(others[0].email)
allowed = ->(user) { Message.searchable_channels(user: user, organization: org).ids.to_set }
allowed_ids = { owner_app => allowed.(owner), typical_app => allowed.(typical), dm_app => allowed.(others[0]) }
names = { owner_app => "owner", typical_app => "typical member (#{typical.email})", dm_app => "DM member (#{others[0].email})" }

puts
puts "#{Message.count} messages (#{Message.where.not(thread_root_id: nil).count} replies, " \
  "#{Message.where.not(deleted_at: nil).count} deleted), #{org.channels.non_direct.count} channels, " \
  "#{org.channels.direct_messages.count} DMs, #{org.users.count} people; #{Rails.env} on #{ActiveRecord::Base.connection.adapter_name}"
puts
puts "## Correctness and permissions"
puts
# Who finds each word: the owner left sb-left and sb-left-archived, never
# joined sb-unjoined, and isn't in sb-private or the DM; the typical member is
# in sb-private, sb-unjoined, sb-left, both archived ones, and the other org
expected = {
  "qqprivroot" => [ dm_app, typical_app ], "qqprivreply" => [ dm_app, typical_app ],
  "qqdmroot" => [ dm_app ], "qqdmreply" => [ dm_app ],
  "qqunjoined" => [ typical_app ], "qqleftpub" => [ typical_app ], "qqarchleft" => [ typical_app ],
  "qqarchmine" => [ owner_app, typical_app ], "qqotherorg" => [],
  "qqowndm" => [ owner_app, dm_app ], "qqnewword" => [ owner_app, dm_app ], "qqoldword" => [], "qqgone" => []
}
# others[0] is in sb-private but not in sb-unjoined, sb-left or the archived ones
expected.each do |word, finders|
  [ owner_app, typical_app, dm_app ].each do |app|
    status, body = get_json(app, search_path(word))
    hits = body.fetch("messages", []).size
    want = finders.include?(app) ? 1 : 0
    check.(status == 200 && hits == want, "#{word}: #{names[app]} gets #{hits}, expected #{want}")
  end
end
# A thread reply is found and links to its thread
_, body = get_json(owner_app, search_path("qqthreadreply"))
hit = body.fetch("messages", []).first
root_id = Message.find_by(id: hit&.dig("id"))&.thread_root_id
check.(hit && root_id && hit["thread_root_id"] == root_id, "qqthreadreply: found with thread_root_id #{hit&.dig("thread_root_id").inspect}")
# A private channel's reply in the in-channel search of a channel the owner isn't in
private_channel = org.channels.find_by!(name: "sb-private")
owner_app.get "/api/v1/channels/#{private_channel.id}/messages/search?q=qqprivreply", headers: JSON_HEADERS
check.(!owner_app.response.successful? || JSON.parse(owner_app.response.body)["messages"].blank?,
  "in-channel search of sb-private as the owner: HTTP #{owner_app.response.status}, no messages")
# Naming a channel or DM the owner can't search finds nothing
%w[in:#sb-private in:#sb-unjoined in:#sb-left in:#elsewhere].each do |filter|
  _, body = get_json(owner_app, search_path("#{filter} search bench"))
  check.(body.fetch("messages", []).empty?, "#{filter} as the owner: no messages")
end
_, body = get_json(owner_app, search_path("in:@\"#{others[1].name}\" qqdmroot"))
check.(body.fetch("messages", []).empty?, "in:@ the other person of a DM the owner isn't in: no messages")

# Paging: the first 3 pages of each query match a plain SQL reference, newest
# first, with no duplicates
reference = ->(user, text) {
  pattern = "%#{Message.sanitize_sql_like(text)}%"
  Message.not_deleted.where(channel_id: Message.searchable_channels(user: user, organization: org).select(:id))
    .where("LOWER(plain_text) LIKE LOWER(?) ESCAPE '\\'", pattern)
    .order(created_at: :desc, id: :desc).limit(Message::SEARCH_LIMIT * 3).pluck(:id)
}
[ [ owner, owner_app, "deploy" ], [ owner, owner_app, "fix test" ], [ owner, owner_app, "ap" ],
  [ typical, typical_app, "deploy" ], [ owner, owner_app, "zanzibarite" ] ].each do |user, app, text|
  ids = []
  before = nil
  3.times do
    _, body = get_json(app, search_path(text, before: before))
    ids.concat(body.fetch("messages", []).map { |m| m["id"] })
    before = body["next_before"] or break
  end
  want = reference.(user, text)
  check.(ids == want, "paging #{text.inspect} as #{user == owner ? "owner" : "typical member"}: #{ids.size} ids match the reference (#{want.size})")
end

# Latency
queries = [
  [ "common word", "deploy" ],
  [ "common word, page 2", :page2 ],
  [ "another common word", "notification" ],
  [ "rare word (6 hits)", "zanzibarite" ],
  [ "rare word (1 hit)", "qqthreadreply" ],
  # Just under and just over Message::COMMON_TERM_MATCHES (2000): the
  # costliest indexed search (it reads and sorts every match) and the
  # cheapest merged one
  [ "1834 matches (under the cutoff)", "x s" ],
  [ "2149 matches (over the cutoff)", "s d" ],
  [ "no results", "qqxqqz" ],
  [ "no results, common trigrams", "deployx" ],
  [ "1 character", "a" ],
  [ "2 characters", "de" ],
  [ "3-letter prefix", "dep" ],
  [ "5-letter prefix", "notif" ],
  [ "phrase (2 words)", "fix test" ],
  [ "phrase (3 words, rare)", "status report today" ],
  [ "phrase, no results", "lunch lunch lunch lunch" ],
  [ "in:#channel + common", "in:#engineering deploy" ],
  [ "in:#channel + rare", "in:#General zanzibarite" ],
  [ "in:#channel only", "in:#random" ],
  [ "from: one person + common", "from:\"#{others[2].name}\" deploy" ],
  [ "from: everyone (prefix) + common", "from:perf release" ],
  [ "from: only", "from:\"#{others[2].name}\"" ],
  [ "in:@ DMs + common", "in:@perf deploy" ],
  [ "has:link + common", "has:link deploy" ],
  [ "date range + common", "after:#{(Date.current - 90).iso8601} before:#{(Date.current - 30).iso8601} deploy" ],
  [ "in-channel endpoint, common", [ :channel, engineering, "deploy" ] ],
  [ "in-channel endpoint, rare", [ :channel, general, "zanzibarite" ] ],
  [ "typical member: common word", [ :typical, "deploy" ] ],
  [ "typical member: 1 character", [ :typical, "a" ] ]
].freeze
_, body = get_json(owner_app, search_path("deploy"))
page2_cursor = body["next_before"]

sql_ms = 0.0
bench_threads = Set.new
ActiveSupport::Notifications.subscribe("sql.active_record") do |event|
  next unless bench_threads.include?(Thread.current)
  next if event.payload[:cached] || %w[SCHEMA TRANSACTION].include?(event.payload[:name])

  sql_ms += event.duration
end

# Runs one request; returns [wall ms, SQL ms, status, hits]
request = ->(spec) {
  app, path = case spec
  in [ :channel, channel, text ] then [ owner_app, "/api/v1/channels/#{channel.id}/messages/search?q=#{CGI.escape(text)}" ]
  in [ :typical, text ] then [ typical_app, search_path(text) ]
  in :page2 then [ owner_app, search_path("deploy", before: page2_cursor) ]
  else [ owner_app, search_path(spec) ]
  end
  sql_ms = 0.0
  t = clock
  app.get path, headers: JSON_HEADERS
  wall = (clock - t) * 1000
  body = JSON.parse(app.response.body) rescue {}
  messages = body.fetch("messages", [])
  leaked = messages.reject { |m| allowed_ids.fetch(app).include?(m.dig("channel", "id") || m["channel_id"]) }
  failures << "leak in #{path}: #{leaked.map { |m| m["id"] }}" if leaked.any?
  [ wall, sql_ms, app.response.status, messages.size ]
}

bench_threads << Thread.current
measure = ->(spec, cold:) {
  cold_ms = nil
  if cold
    ActiveRecord::Base.connection_pool.disconnect!
    cold_ms = request.(spec).first
  end
  WARMUP.times { request.(spec) }
  runs = Array.new(RUNS) { request.(spec) }
  walls = runs.map(&:first).sort
  sqls = runs.map { |r| r[1] }.sort
  { cold: cold_ms, p50: percentile(walls, 0.5), p95: percentile(walls, 0.95), sql50: percentile(sqls, 0.5),
    sql95: percentile(sqls, 0.95), status: runs.last[2], hits: runs.last[3] }
}

idle = queries.to_h { |label, spec| [ label, measure.(spec, cold: true) ] }

# The same with a send every 50 ms from another thread of this process
stop_sender = false
sender_app = sign_in(others[1].email)
sends_during = []
sender = Thread.new do
  until stop_sender
    t = clock
    sender_app.post "/api/v1/channels/#{sends_channel.id}/messages", params: { message: { content: "Search bench send" } }, headers: JSON_HEADERS
    sends_during << [ (clock - t) * 1000, sender_app.response.status ]
    spin(0.05)
  end
end
loaded = queries.to_h { |label, spec| [ label, measure.(spec, cold: false) ] }
stop_sender = true
sender.join

puts
puts "## Latency (ms; #{RUNS} runs after #{WARMUP} warm-up)"
puts
puts "| Query | Hits | Cold | p50 | p95 | SQL p50 | SQL p95 | p50 with sends | p95 with sends |"
puts "|---|---:|---:|---:|---:|---:|---:|---:|---:|"
queries.each do |label, spec|
  i, l = idle[label], loaded[label]
  shown = spec.is_a?(String) ? spec : (spec.is_a?(Array) ? spec.last : "deploy, before: cursor")
  puts format("| %s `%s`%s | %d | %.1f | %.1f | %.1f | %.1f | %.1f | %.1f | %.1f |", label, shown,
    i[:status] == 200 ? "" : " (HTTP #{i[:status]})", i[:hits], i[:cold], i[:p50], i[:p95], i[:sql50], i[:sql95], l[:p50], l[:p95])
end
all95 = idle.values.map { |r| r[:p95] }.sort
puts format("\nWorst p95 idle %.1f ms, with sends %.1f ms. Sends meanwhile: %d, p50 %.1f ms, p95 %.1f ms, errors %d",
  all95.last, loaded.values.map { |r| r[:p95] }.max, sends_during.size,
  percentile(sends_during.map(&:first).sort, 0.5), percentile(sends_during.map(&:first).sort, 0.95),
  sends_during.count { |_, status| !(200..299).cover?(status) })

# Writer blocking
send_for = ->(app, seconds) {
  times = []
  errors = 0
  deadline = clock + seconds
  i = 0
  while clock < deadline
    t = clock
    app.post "/api/v1/channels/#{sends_channel.id}/messages", params: { message: { content: "Search bench send #{i += 1}" } }, headers: JSON_HEADERS
    times << (clock - t) * 1000
    errors += 1 unless app.response.successful?
    spin(0.05)
  end
  times.sort!
  { count: times.size, p50: percentile(times, 0.5), p95: percentile(times, 0.95), max: times.last, errors: errors }
}
searches_line = ->(times, errors) {
  times = times.sort
  format("%d searches, p50 %.0f ms, p95 %.0f ms, errors %d", times.size, percentile(times, 0.5), percentile(times, 0.95), errors)
}
rows = []
writer = sign_in(owner.email)
rows << [ "alone", send_for.(writer, SECONDS), "" ]

searcher_apps = Array.new(SEARCHERS) { |i| sign_in(searchers[i].email) }
stop_search = false
search_times = Queue.new
search_errors = 0
threads = searcher_apps.each_with_index.map do |app, n|
  Thread.new do
    i = n
    until stop_search
      t = clock
      app.get search_path(HEAVY[i % HEAVY.size]), headers: JSON_HEADERS
      search_times << (clock - t) * 1000
      search_errors += 1 unless app.response.successful?
      i += 1
    end
  end
end
sleep 1
row = send_for.(writer, SECONDS)
stop_search = true
threads.each(&:join)
rows << [ "#{SEARCHERS} searcher threads, same process", row, searches_line.(Array.new(search_times.size) { search_times.pop }, search_errors) ]

stop_file = Rails.root.join("tmp", "search-bench-stop-#{Process.pid}").to_s
File.delete(stop_file) if File.exist?(stop_file)
children = Array.new(SEARCHERS) do |i|
  env = ENV.to_h.merge("SEARCH_BENCH_CHILD" => "search", "SEARCH_BENCH_EMAIL" => searchers[SEARCHERS + i].email, "SEARCH_BENCH_STOP" => stop_file)
  IO.popen(env, [ "bin/rails", "runner", __FILE__ ], err: File::NULL)
end
children.each do |io|
  loop do
    line = io.gets
    break if line.nil? || line.start_with?("READY")
  end
end
sleep 1
row = send_for.(writer, SECONDS)
File.write(stop_file, "")
results = children.map { |io| JSON.parse(io.read[/RESULT (.*)/, 1] || "{}").tap { io.close } }
File.delete(stop_file)
rows << [ "#{SEARCHERS} searcher processes", row,
  searches_line.(results.flat_map { |r| r.fetch("times", []) }, results.sum { |r| r.fetch("errors", 0) }) ]

puts
puts "## Writer blocking: sends to a #{sends_channel.channel_memberships.count}-member channel, #{SECONDS.to_i} s each"
puts
puts "| Next to | Sends | p50 ms | p95 ms | Slowest ms | Errors | Searches meanwhile |"
puts "|---|---:|---:|---:|---:|---:|---|"
rows.each do |label, r, searches|
  puts format("| %s | %d | %.1f | %.1f | %.1f | %d | %s |", label, r[:count], r[:p50], r[:p95], r[:max] || 0, r[:errors], searches)
end

# The sends stay out of later runs' results
sends_channel.messages.where("plain_text LIKE 'Search bench send%'").find_each(&:destroy!)

puts
if failures.empty?
  puts "All correctness and permission checks passed."
else
  puts "#{failures.size} FAILED:"
  failures.each { |f| puts "  #{f}" }
  $stdout.flush
  exit! 1 # plain exit makes the runner print a backtrace
end
