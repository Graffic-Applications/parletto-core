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
# endpoints whose label contains that text ("search|thread" for either). PERF_SQL=1 prints each endpoint's
# slowest SQL statement and any statement it runs 3 or more times (an N+1).
# The "Send message" rows post real messages; each row deletes them and puts
# the channel's unread state back afterwards (PCORE-472).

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
# The smallest public and private channels the owner is in, for the send rows
smallest = ->(kind) {
  org.channels.where(kind: kind).joins(:channel_memberships).where(channel_memberships: { user_id: owner.id })
    .min_by { |channel| channel.channel_memberships.count }
}
small_public, small_private = smallest.(:public_channel), smallest.(:private_channel)
fanout_message = engineering.messages.in_channel_timeline.where(thread_root_id: nil).order(id: :desc).first
# The reply, edit and delete rows (PCORE-497): a thread in the channel
# everyone is in, and a message of the owner's there to edit
reply_root = engineering.messages.where(thread_root_id: nil).order(replies_count: :desc).first
own_message = engineering.messages.in_channel_timeline.where(user: owner, thread_root_id: nil).order(id: :desc).first
fanout_reply = reply_root.replies.order(:id).last
# A deletion's job sends counts to those whose badge it took it off: here,
# as for a message nobody had read, every member
member_ids = engineering.channel_memberships.where.not(user_id: owner.id).pluck(:user_id)
people = org.users.count
# The poll rows (PCORE-501): a poll in the channel everyone is in, which half
# of them have voted in. perf_seed makes no polls, so the first run adds it.
bench_poll = Poll.joins(:message).find_by(messages: { channel_id: engineering.id }, question: "Perf bench poll") || begin
  poll_message = Message.new(user: owner, channel: engineering, content: "<div>📊 Poll: Perf bench poll</div>")
  poll_message.poll = Poll.build_from(question: "Perf bench poll", option_texts: %w[Yes No Later])
  poll_message.save!
  options = poll_message.poll.options.to_a
  voters = engineering.channel_memberships.where.not(user_id: owner.id).pluck(:user_id).each_slice(2).map(&:first)
  PollVote.insert_all(voters.each_with_index.map { |user_id, index|
    { poll_id: poll_message.poll.id, poll_option_id: options[index % options.size].id, user_id: user_id }
  })
  poll_message.poll
end
bench_option = bench_poll.options.first
# perf_seed inserts explicit ids, so PG's sequences still start at 1
if ActiveRecord::Base.connection.adapter_name.match?(/postg/i)
  ActiveRecord::Base.connection.tables.each { |table| ActiveRecord::Base.connection.reset_pk_sequence!(table) }
end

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
  [ "Org members", "/api/v1/organizations/#{org.id}/members" ],
  # Each send's message is deleted and the channel's unread state put back after the row
  [ "Send message: public channel (#{people} members)", "#{ch}/#{engineering.id}/messages", :post, engineering ],
  [ "Send message: public channel (#{small_public.channel_memberships.count} members)", "#{ch}/#{small_public.id}/messages", :post, small_public ],
  [ "Send message: private channel (#{small_private.channel_memberships.count} members)", "#{ch}/#{small_private.id}/messages", :post, small_private ],
  # The thread rows also put back the thread's participations and reply count
  [ "Thread reply (#{people} members)", "#{ch}/#{engineering.id}/messages/#{reply_root.id}/replies", :post, engineering, { root: reply_root } ],
  [ "Thread reply, also sent to channel (#{people} members)", "#{ch}/#{engineering.id}/messages/#{reply_root.id}/replies", :post, engineering,
    { root: reply_root, params: { also_in_channel: true } } ],
  # Each run replies to a new root, so every member gets a participation
  [ "Thread reply: first in its thread (#{people} members)", -> { "#{ch}/#{engineering.id}/messages/#{Message.create!(user: owner, channel: engineering, content: "Bench root").id}/replies" },
    :post, engineering, { root: :new } ],
  [ "Edit message (#{people} members)", "#{ch}/#{engineering.id}/messages/#{own_message.id}", :patch, engineering, { edited: own_message } ],
  # Each run deletes a message posted for it
  [ "Delete message (#{people} members)", -> { "#{ch}/#{engineering.id}/messages/#{Message.create!(user: owner, channel: engineering, content: "Bench message").id}" },
    :delete, engineering ],
  # What a send over MessageNotificationService.inline_recipient_limit leaves
  # to the job runner: telling all #{people} people
  [ "Send message: fan-out job (#{people} members)", :job, ->(_) { MessageFanoutJob.new.perform(fanout_message, org) } ],
  # The same for a reply (as if also sent to the channel: not saved), an edit and a deletion
  [ "Thread reply: fan-out job (#{people} members)", :job, ->(_) { MessageFanoutJob.new.perform(fanout_reply, org, "thread_reply") } ],
  [ "Thread reply, also sent to channel: fan-out job (#{people} members)", :job,
    ->(_) { MessageFanoutJob.new.perform(Message.find(fanout_reply.id).tap { |reply| reply.also_in_channel = true }, org, "thread_reply") } ],
  [ "Edit message: fan-out job (#{people} members)", :job, ->(_) { MessageFanoutJob.new.perform(own_message, org, "edited") } ],
  [ "Delete message: fan-out job (#{people} members)", :job,
    ->(_) { MessageFanoutJob.new.perform(own_message, org, "deleted", { channel_users: [ [ engineering.id, member_ids ] ], participations: [] }) } ],
  # Reactions, pins and bookmarks (PCORE-500). A reaction toggles, so the runs
  # alternate adding and removing it; a pin row unpins first, a bookmark row
  # clears the bench's bookmarks first, outside the timing
  [ "React to message (#{people} members)", "#{ch}/#{engineering.id}/messages/#{fanout_message.id}/reactions", :post, nil,
    { body: { emoji: "🏁" }, drain: true, cleanup: -> {
      fanout_message.reactions.where(user: owner, emoji: "🏁").destroy_all
      ReactionEvent.where(message: fanout_message, emoji: "🏁").delete_all
    } } ],
  [ "Pin message (#{people} members)", -> { Pin.where(message: fanout_message).delete_all && "#{ch}/#{engineering.id}/pins" }, :post, nil,
    { body: { message_id: fanout_message.id }, drain: true, cleanup: -> { Pin.where(message: fanout_message).delete_all } } ],
  [ "Add bookmark (#{people} members)", -> { engineering.channel_bookmarks.where(title: "Perf bench").delete_all && "#{ch}/#{engineering.id}/bookmarks" }, :post, nil,
    { body: { title: "Perf bench", url: "https://example.test/bench" }, drain: true, cleanup: -> { engineering.channel_bookmarks.where(title: "Perf bench").delete_all } } ],
  # What the three send from ChannelFanoutJob beyond 100 recipients: the same
  # payload to everyone, so one row stands for all of them
  [ "Reaction, pin or bookmark: fan-out job (#{people} members)", :job,
    ->(_) {
      ChannelFanoutJob.new.perform(engineering, { type: "reaction_update", message_id: fanout_message.id, channel_id: engineering.id,
        reactions: [ { emoji: "🏁", users: [ { id: owner.id, name: owner.name } ] } ] })
    }, nil, { job: "ChannelFanoutJob" } ],
  # A rename and a vote (PCORE-501). The rename row puts the name back before
  # each run, the vote row takes back the owner's vote, both outside the timing.
  # A topic or posting change sends the same as a rename.
  [ "Rename channel (#{people} members)", -> { engineering.update_columns(name: "engineering") && "#{ch}/#{engineering.id}" }, :patch, nil,
    { body: { channel: { name: "engineering-bench" } }, drain: true, cleanup: -> {
      engineering.update_columns(name: "engineering")
      AuditEvent.where(action: "channel_updated", target: engineering).delete_all
    } } ],
  [ "Vote in poll (#{people} members)", -> { PollVote.where(poll: bench_poll, user: owner).delete_all && "#{ch}/#{engineering.id}/polls/#{bench_poll.id}/vote" }, :post, nil,
    { body: { option_id: bench_option.id }, drain: true, cleanup: -> { PollVote.where(poll: bench_poll, user: owner).delete_all } } ],
  [ "Rename channel: fan-out job (#{people} members)", :job,
    ->(_) {
      ChannelFanoutJob.new.perform(engineering, { type: "channel_updated", channel_id: engineering.id, channel_name: engineering.name,
        channel_description: engineering.description, channel_kind: engineering.kind, only_owners_can_post: engineering.only_owners_can_post,
        organization_id: engineering.organization_id })
    }, nil, { job: "ChannelFanoutJob" } ],
  # Each of the channel's members gets a payload of their own
  [ "Vote in poll: fan-out job (#{people} members)", :job, ->(_) { PollFanoutJob.new.perform(bench_poll) }, nil, { job: "PollFanoutJob" } ]
].select { |label, *| ENV["PERF_ONLY"].blank? || ENV["PERF_ONLY"].downcase.split("|").any? { |only| label.downcase.include?(only) } }.freeze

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

# A send bumps every member's unread count and the channel's last message;
# put them back and delete what the row sent
channel_state = ->(channel) {
  [ Message.maximum(:id), channel.reload.last_message_at, channel.channel_memberships.pluck(:id, :last_read_at, :unread_count) ]
}
restore_channel_state = ->(channel, (last_id, last_message_at, rows)) {
  sent = Message.where(channel: channel).where("id > ?", last_id)
  ThreadParticipation.where(root_message_id: sent.select(:id)).delete_all
  sent.find_each(&:destroy!)
  channel.update_columns(last_message_at: last_message_at)
  rows.each do |id, last_read_at, unread_count|
    ChannelMembership.where(id: id).update_all(last_read_at: last_read_at, unread_count: unread_count)
  end
}

# Solid Cable writes broadcasts from a thread of its own, and trims old ones
# from a pool, which a send to a thousand people keeps busy for a while after
# the response; wait for both between sends, so each one is timed on its own
# as a person's would be
cable_writer = -> {
  pubsub = ActionCable.server.pubsub
  pubsub.respond_to?(:broadcaster, true) ? pubsub.send(:broadcaster) : nil
}
drain_cable = -> {
  writer = cable_writer.()
  next unless writer

  queue, trims = writer.send(:queue), writer.send(:background)
  # Spin rather than sleep: a request right after a nap runs cold, up to
  # twice as slow on PostgreSQL in Docker
  spin = ->(seconds) {
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + seconds
    Thread.pass while Process.clock_gettime(Process::CLOCK_MONOTONIC) < deadline
  }
  spin.(0.01) until queue.empty? && trims.scheduled_task_count == trims.completed_task_count
  spin.(0.05) # the batch it popped last
}

# A reply bumps its thread's participations and reply count, and the first
# one in a thread gives every member a participation; an edit changes the
# message and keeps its history. These put them back.
thread_state = ->(root) {
  [ root.reload.replies_count, root.thread_participations.pluck(:id, :last_read_at, :unread_count, :muted) ]
}
restore_thread_state = ->(root, (replies_count, rows)) {
  root.thread_participations.where.not(id: rows.map(&:first)).delete_all
  rows.each do |id, last_read_at, unread_count, muted|
    ThreadParticipation.where(id: id).update_all(last_read_at: last_read_at, unread_count: unread_count, muted: muted)
  end
  root.update_columns(replies_count: replies_count)
}
edit_state = ->(message) { [ message.reload.content.to_s, message.edited_at, message.message_edits.pluck(:id) ] }
restore_edit_state = ->(message, (content, edited_at, edit_ids)) {
  message.message_edits.where.not(id: edit_ids).destroy_all
  message.update!(content: content)
  message.update_columns(edited_at: edited_at)
}

ENDPOINTS.each do |label, path, verb, sent_to, options = {}|
  before_send = channel_state.(sent_to) if sent_to
  root = options[:root].is_a?(Message) ? options[:root] : nil
  before_thread = thread_state.(root) if root
  before_edit = edit_state.(options[:edited]) if options[:edited]
  shown = path.is_a?(Proc) ? "#{ch}/…" : path
  request = if path.is_a?(Symbol)
    ->(_) { verb.(notifications) }
  else
    headers = shown.start_with?("/api/") ? { "Accept" => "application/json" } : {}
    params = options[:body] || (sent_to && verb != :delete ? { message: { content: "Deploy notes for the perf bench", **options.fetch(:params, {}) } } : nil)
    ->(resolved) { app.public_send(verb || :get, resolved, params: params, headers: headers) }
  end
  # A path given as a lambda makes what the request needs (a new root, a
  # message to delete), outside the timing
  resolve = -> { path.is_a?(Proc) ? path.() : path }
  WARMUP.times { request.(resolve.()) }
  drain_cable.() if sent_to || path == :job || options[:drain]
  status = path.is_a?(Symbol) ? 200 : app.response.status
  times = []
  counts = []
  slow = []
  RUNS.times do
    resolved = resolve.()
    queries = cached = 0
    slowest = nil
    statements.clear
    t =Process.clock_gettime(Process::CLOCK_MONOTONIC)
    request.(resolved)
    times << (Process.clock_gettime(Process::CLOCK_MONOTONIC) - t) * 1000
    counts << [ queries, cached ]
    slow << slowest if slowest
    drain_cable.() if sent_to || path == :job || options[:drain]
  end
  # The restores below run queries of their own
  last_statements = statements.dup
  restore_read_state.() if verb
  options[:cleanup]&.()
  restore_edit_state.(options[:edited], before_edit) if options[:edited]
  restore_channel_state.(sent_to, before_send) if sent_to
  # After the channel restore, whose deleted replies count down replies_count
  restore_thread_state.(root, before_thread) if root
  times.sort!
  q, c = counts.last
  shown_path = { cable: "cable: NotificationsChannel", job: "job: #{options.fetch(:job, "MessageFanoutJob")}" }[path] || shown.sub(/\?.*/) { |qs| qs.length > 30 ? "#{qs[0, 30]}…" : qs }
  puts format("| %s | `%s` | %.1f | %.1f | %d%s | %d |", label + ((200..299).cover?(status) ? "" : " (HTTP #{status})"),
    shown_path, percentile(times, 0.5), percentile(times, 0.95), q, c.positive? ? " (+#{c} cached)" : "", { cable: -> { cable.transmissions.last.to_json.bytesize }, job: -> { 0 } }.fetch(path) { -> { app.response.body.bytesize } }.())
  next if ENV["PERF_SQL"].blank?
  if (worst = slow.max_by(&:first))
    puts "|  ↳ slowest SQL #{worst[0].round(1)} ms | `#{worst[1].squish.first(200)}` | | | | |"
  end
  # Statements run 3+ times in one request: likely N+1s
  last_statements.select { |_, n| n >= 3 }.each do |sql, n|
    puts "|  ↳ #{n}× | `#{sql.first(200)}` | | | | |"
  end
end
