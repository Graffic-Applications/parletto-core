# Seeds one large organization for performance checks (PCORE-436): 200 people,
# 50 channels with mixed membership, ~100k messages skewed towards a few hot
# channels, threads, DMs, reactions, mentions and pins. Unread counts, reply
# counts and last_message_at are kept consistent with the rows inserted.
#
# Rows go in with insert_all, so callbacks, broadcasts and jobs don't run.
# It refuses to run unless the primary database file has "perf" in its name,
# so the dev and test databases are never touched. Run it on a fresh file:
#
#   export PERF_ENV="RAILS_ENV=production SECRET_KEY_BASE_DUMMY=1 DISABLE_SSL=true DATABASE_URL=sqlite3:storage/perf.sqlite3"
#   rm -f storage/perf.sqlite3*
#   env $PERF_ENV bin/rails db:prepare
#   env $PERF_ENV bin/rails runner script/perf_seed.rb
#   env $PERF_ENV bin/rails runner script/perf_bench.rb     # timings, see that file
#
# Sign in as perf1@example.test / perf-password-1 (the owner). Sizes can be
# changed with PERF_USERS, PERF_CHANNELS and PERF_MESSAGES.
# Production mode also uses storage/production_{cache,queue,cable}.sqlite3,
# which db:prepare creates; delete them with the perf file when done.

db_path = ActiveRecord::Base.connection_db_config.database.to_s
abort "perf_seed: the database must be a file with \"perf\" in its name (got #{db_path.inspect}); set DATABASE_URL=sqlite3:storage/perf.sqlite3" unless File.basename(db_path).include?("perf")
abort "perf_seed: #{db_path} already has an organization; start from a fresh file" if Organization.exists?

USERS = Integer(ENV.fetch("PERF_USERS", 200))
CHANNELS = Integer(ENV.fetch("PERF_CHANNELS", 50))
MESSAGES = Integer(ENV.fetch("PERF_MESSAGES", 100_000))
HOT_CHANNELS = 3 # each gets 20% of the messages
DAYS = 180
BATCH = 5_000

rng = Random.new(436)
now = Time.current.change(usec: 0)
start = now - DAYS.days
started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
log = ->(msg) { puts format("[%6.1fs] %s", Process.clock_gettime(Process::CLOCK_MONOTONIC) - started, msg) }
insert = ->(model, rows) { rows.each_slice(BATCH) { |slice| model.insert_all!(slice) } }

WORDS = %w[
  deploy release build review merge branch ticket design meeting lunch coffee
  customer invoice dashboard metrics latency database index cache queue worker
  sprint roadmap planning feedback launch bug fix test staging production api
  mobile web android ios login password email notification search sidebar
  thread reaction emoji channel message update status report today tomorrow
].freeze
# A word only a handful of messages contain, for the rare-term search
RARE_WORD = "zanzibarite"
sentence = -> { Array.new(rng.rand(4..18)) { WORDS[rng.rand(WORDS.size)] }.join(" ").capitalize + "." }

# People. One digest for everyone, so seeding doesn't spend minutes in bcrypt.
digest = BCrypt::Password.create("perf-password-1", cost: BCrypt::Engine::MIN_COST)
org = Organization.create!(name: "Perf Org", slug: "perf-org")
insert.(User, (1..USERS).map { |i|
  { name: "Perf User #{i}", email: "perf#{i}@example.test", password_digest: digest,
    last_organization_id: org.id, created_at: start, updated_at: start }
})
user_ids = User.order(:id).pluck(:id)
owner_id = user_ids.first
name_of = User.where(id: user_ids).pluck(:id, :name).to_h
insert.(OrganizationMembership, user_ids.map { |uid|
  { organization_id: org.id, user_id: uid, role: uid == owner_id ? "owner" : "member", created_at: start, updated_at: start }
})
log.("#{user_ids.size} users")

# Channels: the hot ones and two more have everyone; the rest a random
# 8-120 people. The owner is in about two thirds of those.
# The organization made its General channel already; that is the first.
channel_rows = (2..CHANNELS).map do |i|
  name = i <= HOT_CHANNELS ? %w[engineering random][i - 2] : "channel-#{i}"
  { organization_id: org.id, name: name, kind: (i % 5 == 0 ? 1 : 0), created_by_id: owner_id,
    description: "Perf channel #{i}", created_at: start, updated_at: start }
end
insert.(Channel, channel_rows)
ChannelMembership.where(channel_id: org.channels.select(:id)).delete_all
channel_ids = org.channels.order(:id).pluck(:id)
members = {}
channel_ids.each_with_index do |cid, i|
  members[cid] = if i < HOT_CHANNELS + 2
    user_ids.dup
  else
    picked = user_ids.sample(rng.rand(8..[ 120, USERS ].min), random: rng)
    picked |= [ owner_id ] if rng.rand < 0.66
    picked
  end
end

# DMs: the owner has 40 (one with 3 people), and 160 more between others.
dm_members = Array.new(40) { |i| ([ owner_id ] + user_ids[1..].sample(i == 0 ? 2 : 1, random: rng)).sort }
dm_members += Array.new(160) { user_ids[1..].sample(2, random: rng).sort }
dm_members.uniq!
insert.(Channel, dm_members.map { { organization_id: org.id, kind: 2, created_at: start, updated_at: start } })
dm_ids = org.channels.where(kind: 2).order(:id).pluck(:id)
dm_ids.zip(dm_members).each { |cid, uids| members[cid] = uids }
membership_rows = members.flat_map do |cid, uids|
  uids.map { |uid| { channel_id: cid, user_id: uid, created_at: start, updated_at: start } }
end
insert.(ChannelMembership, membership_rows)
log.("#{channel_ids.size} channels, #{dm_ids.size} DMs, #{membership_rows.size} channel memberships")

# How many messages (roots and replies) each channel gets: 20% for each hot
# channel, 5% across the DMs, and the rest spread unevenly (a power law)
dm_share = (MESSAGES * 0.05).to_i
hot_share = (MESSAGES * 0.2).to_i
rest = MESSAGES - HOT_CHANNELS * hot_share - dm_share
weights = channel_ids.drop(HOT_CHANNELS).each_index.map { |i| 1.0 / (i + 1)**0.8 }
weight_sum = weights.sum
counts = {}
channel_ids.first(HOT_CHANNELS).each { |cid| counts[cid] = hot_share }
channel_ids.drop(HOT_CHANNELS).each_with_index { |cid, i| counts[cid] = [ (rest * weights[i] / weight_sum).round, 1 ].max }
dm_ids.each { |cid| counts[cid] = [ dm_share / dm_ids.size, 1 ].max }

# Messages. Ids are given up front, in created_at order, so a thread's
# replies come after its root and paging by id matches paging by time.
# 78% of each channel's messages are roots; the rest become replies below.
next_id = (Message.maximum(:id) || 0) + 1
messages = []
counts.each do |cid, count|
  uids = members[cid]
  Array.new((count * 0.78).ceil) { start + rng.rand(DAYS.days.to_i) }.each do |at|
    messages << { channel_id: cid, user_id: uids[rng.rand(uids.size)], created_at: at }
  end
end
messages.sort_by! { |m| m[:created_at] }
messages.each { |m| m[:id] = (next_id += 1) - 1 }

# Threads of 1-6 replies, and one in ten of 15-40
by_channel = messages.group_by { |m| m[:channel_id] }
replies = []
by_channel.each do |cid, roots|
  uids = members[cid]
  wanted = counts[cid] - roots.size
  threads = 0
  while wanted > 0 && threads < roots.size
    root = roots[rng.rand(roots.size)]
    next if root[:thread]
    root[:thread] = true
    threads += 1
    n = [ rng.rand < 0.1 ? rng.rand(15..40) : rng.rand(1..6), wanted ].min
    at = root[:created_at]
    n.times do
      at = [ at + rng.rand(30..3_600), now ].min
      replies << { channel_id: cid, user_id: uids[rng.rand(uids.size)], created_at: at, root: root[:id],
        also_in_channel: rng.rand < 0.03 }
    end
    wanted -= n
  end
end
replies.sort_by! { |m| m[:created_at] }
replies.each { |m| m[:id] = (next_id += 1) - 1 }
all = messages + replies
log.("#{messages.size} roots, #{replies.size} replies planned")

# Mentions in 3% of messages, a third of them of the owner where they can be
mention_rows = []
message_rows = []
rich_rows = []
rare_left = 6
all.each do |m|
  text = sentence.()
  if rare_left > 0 && rng.rand < 0.0001
    text += " #{RARE_WORD}"
    rare_left -= 1
  end
  html = "<div>#{ERB::Util.html_escape(text)}</div>"
  if rng.rand < 0.03
    uids = members[m[:channel_id]] - [ m[:user_id] ]
    target = uids.include?(owner_id) && rng.rand < 0.33 ? owner_id : uids.sample(random: rng)
    if target
      span = %(<span class="mention">@#{name_of[target]}</span>)
      html = %(<div><action-text-attachment content-type="text/x-mention" content="#{ERB::Util.html_escape(span)}"></action-text-attachment> #{ERB::Util.html_escape(text)}</div>)
      text = "@#{name_of[target]} #{text}"
      mention_rows << { message_id: m[:id], user_id: target, created_at: m[:created_at], updated_at: m[:created_at] }
    end
  end
  message_rows << { id: m[:id], channel_id: m[:channel_id], user_id: m[:user_id], thread_root_id: m[:root],
    also_in_channel: m[:also_in_channel] || false, plain_text: text, created_at: m[:created_at], updated_at: m[:created_at] }
  rich_rows << { record_type: "Message", record_id: m[:id], name: "content", body: html,
    created_at: m[:created_at], updated_at: m[:created_at] }
end
insert.(Message, message_rows)
insert.(ActionText::RichText, rich_rows)
insert.(Mention, mention_rows)
log.("#{message_rows.size} messages, #{mention_rows.size} mentions")

# Reactions on 8% of messages, 1-6 each
emojis = %w[👍 🎉 😂 ❤️ 👀 🚀 ✅ 🙏]
reaction_rows = []
all.each do |m|
  next unless rng.rand < 0.08
  uids = members[m[:channel_id]]
  rng.rand(1..6).times do
    reaction_rows << { message_id: m[:id], user_id: uids[rng.rand(uids.size)], emoji: emojis[rng.rand(emojis.size)],
      created_at: m[:created_at], updated_at: m[:created_at] }
  end
end
reaction_rows.uniq! { |r| r.values_at(:message_id, :user_id, :emoji) }
insert.(Reaction, reaction_rows)

# A few pins in each hot channel
pin_rows = by_channel.slice(*channel_ids.first(HOT_CHANNELS)).flat_map do |cid, roots|
  roots.sample(5, random: rng).map { |m| { channel_id: cid, message_id: m[:id], pinned_by_id: owner_id, created_at: now, updated_at: now } }
end
insert.(Pin, pin_rows)
log.("#{reaction_rows.size} reactions, #{pin_rows.size} pins")

# Thread participants: the root's author and everyone who replied
author_of = messages.to_h { |m| [ m[:id], m[:user_id] ] }
participation_rows = replies.group_by { |r| r[:root] }.flat_map do |root_id, rs|
  ([ author_of[root_id] ] + rs.map { |r| r[:user_id] }).uniq.map do |uid|
    { root_message_id: root_id, user_id: uid, created_at: rs.first[:created_at], updated_at: rs.first[:created_at] }
  end
end
insert.(ThreadParticipation, participation_rows)
log.("#{participation_rows.size} thread participations")

# Derived columns, as the app keeps them
conn = ActiveRecord::Base.connection
conn.execute(<<~SQL)
  UPDATE messages SET replies_count = (SELECT COUNT(*) FROM messages r WHERE r.thread_root_id = messages.id)
  WHERE id IN (SELECT DISTINCT thread_root_id FROM messages WHERE thread_root_id IS NOT NULL)
SQL
conn.execute(<<~SQL)
  UPDATE channels SET last_message_at = (SELECT MAX(created_at) FROM messages m WHERE m.channel_id = channels.id)
  WHERE organization_id = #{org.id}
SQL

# Read points: most people are caught up to somewhere in the last two days;
# the owner has a backlog in a quarter of their channels.
read_at = {}
ChannelMembership.where(channel_id: members.keys).pluck(:id, :user_id).each do |id, uid|
  lag = uid == owner_id ? (rng.rand < 0.25 ? rng.rand(3.days.to_i) : 0) : rng.rand(2.days.to_i)
  read_at[id] = now - lag
end
read_at.group_by { |_, at| at }.each { |at, pairs| ChannelMembership.where(id: pairs.map(&:first)).update_all(last_read_at: at) }
conn.execute(<<~SQL)
  UPDATE channel_memberships SET unread_count = (
    SELECT COUNT(*) FROM messages m
    WHERE m.channel_id = channel_memberships.channel_id
      AND m.user_id != channel_memberships.user_id
      AND m.deleted_at IS NULL
      AND (m.thread_root_id IS NULL OR m.also_in_channel = #{conn.quoted_true})
      AND m.created_at > channel_memberships.last_read_at)
  WHERE channel_id IN (SELECT id FROM channels WHERE organization_id = #{org.id})
SQL
ThreadParticipation.where(root_message_id: replies.map { |r| r[:root] }.uniq).update_all(last_read_at: now - 1.day)
conn.execute(<<~SQL)
  UPDATE thread_participations SET unread_count = (
    SELECT COUNT(*) FROM messages m
    WHERE m.thread_root_id = thread_participations.root_message_id
      AND m.user_id != thread_participations.user_id
      AND m.deleted_at IS NULL
      AND m.created_at > thread_participations.last_read_at)
SQL
conn.execute("ANALYZE")
log.("counters done")

puts
puts "Seeded #{org.name} (id #{org.id}): #{User.count} users, #{org.channels.non_direct.count} channels, " \
  "#{org.channels.direct_messages.count} DMs, #{Message.count} messages (#{Message.where.not(thread_root_id: nil).count} replies), " \
  "#{Reaction.count} reactions, #{Mention.count} mentions"
puts "Largest channels: " + Message.group(:channel_id).order(Arel.sql("COUNT(*) DESC")).limit(5).count.map { |cid, n| "#{Channel.find(cid).name || "dm"} #{n}" }.join(", ")
puts "Sign in as perf1@example.test / perf-password-1"
