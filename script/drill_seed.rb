# Dev only: seeds one year-old organization for the backup and restore drill
# (PCORE-550) on a scratch Docker Compose install. Nothing runs it; it is
# copied into a container that has no organization yet:
#
#   docker compose cp script/drill_seed.rb web:/tmp/drill_seed.rb
#   docker compose exec -e DRILL_SEED=1 -e DRILL_MANIFEST=/tmp/drill_manifest.json \
#     web bin/rails runner /tmp/drill_seed.rb
#
# 20 people, 30 channels, ~100k messages (threads, reactions, edits, mentions,
# in the search index), 3k files of ~3 GB in all (ten at the upload limit)
# embedded in messages, 3 bots with tokens, two-factor sign-in for 3 people
# and 3 push subscriptions. Sizes: DRILL_MESSAGES, DRILL_FILES, DRILL_FILES_MB.
# The manifest (password, 2FA secrets, bot tokens, sample files) is what
# script/drill_check.rb checks a restored install against.
#
# Text messages go in with insert_all, so their callbacks don't run; the
# search index fills from its triggers. Files go through
# OrganizationFileUpload and their messages through Message.create!, so
# embeds are recorded the way the composer's are.

require "digest"
require "json"

abort "drill_seed: dev only; set DRILL_SEED=1 to seed this database" unless ENV["DRILL_SEED"] == "1"
abort "drill_seed: the database already has an organization; start from a fresh install" if Organization.exists?

MESSAGES = Integer(ENV.fetch("DRILL_MESSAGES", 100_000))
FILES = Integer(ENV.fetch("DRILL_FILES", 3_000))
FILES_BYTES = Integer(ENV.fetch("DRILL_FILES_MB", 3_000)) * 1024 * 1024
USERS = 20
CHANNELS = 30
DAYS = 365
BATCH = 5_000
PASSWORD = "drill-password-1".freeze
RARE_WORD = "zanzibarite".freeze
manifest_path = ENV.fetch("DRILL_MANIFEST")

rng = Random.new(550)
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
].freeze
sentence = -> { Array.new(rng.rand(4..18)) { WORDS[rng.rand(WORDS.size)] }.join(" ").capitalize + "." }

# People: real bcrypt at the lowest cost, so every one of them can sign in
digest = BCrypt::Password.create(PASSWORD, cost: BCrypt::Engine::MIN_COST)
org = Organization.create!(name: "Drill Org", slug: "drill-org")
insert.(User, (1..USERS).map { |i|
  { name: "Drill User #{i}", email: "drill#{i}@example.test", password_digest: digest,
    last_organization_id: org.id, created_at: start, updated_at: start }
})
users = User.where("email LIKE 'drill%@example.test'").order(:id).to_a
user_ids = users.map(&:id)
owner = users.first
insert.(OrganizationMembership, user_ids.map { |uid|
  { organization_id: org.id, user_id: uid, role: uid == owner.id ? "owner" : "member", created_at: start, updated_at: start }
})

# Channels: the organization's General plus 29, half of them with everyone
insert.(Channel, (2..CHANNELS).map { |i|
  { organization_id: org.id, name: "channel-#{i}", kind: (i % 6 == 0 ? 1 : 0), created_by_id: owner.id,
    description: "Drill channel #{i}", created_at: start, updated_at: start }
})
ChannelMembership.where(channel_id: org.channels.select(:id)).delete_all
channel_ids = org.channels.order(:id).pluck(:id)
members = channel_ids.each_with_index.to_h do |cid, i|
  [ cid, i.even? ? user_ids.dup : (user_ids.sample(rng.rand(4..USERS), random: rng) | [ owner.id ]) ]
end
insert.(ChannelMembership, members.flat_map { |cid, uids|
  uids.map { |uid| { channel_id: cid, user_id: uid, last_read_at: now, created_at: start, updated_at: start } }
})
log.("#{users.size} users, #{channel_ids.size} channels")

# Messages over the year; 80% roots, the rest replies in threads of 1-12
next_id = (Message.maximum(:id) || 0) + 1
roots = Array.new((MESSAGES * 0.8).to_i) do
  cid = channel_ids[(rng.rand**2 * channel_ids.size).floor]
  { channel_id: cid, user_id: members[cid].sample(random: rng), created_at: start + rng.rand(DAYS.days.to_i) }
end.sort_by { |m| m[:created_at] }
roots.each { |m| m[:id] = (next_id += 1) - 1 }
replies = []
while replies.size < MESSAGES - roots.size
  root = roots[rng.rand(roots.size)]
  at = root[:created_at]
  rng.rand(1..12).times do
    at += rng.rand(30..3_600)
    replies << { channel_id: root[:channel_id], user_id: members[root[:channel_id]].sample(random: rng),
      created_at: [ at, now ].min, root: root[:id] }
  end
end
replies = replies.first(MESSAGES - roots.size).sort_by { |m| m[:created_at] }
replies.each { |m| m[:id] = (next_id += 1) - 1 }
all = roots + replies

message_rows = []
rich_rows = []
mention_rows = []
edit_rows = []
rare_left = 6
all.each do |m|
  text = sentence.()
  text += " #{RARE_WORD}" if rare_left > 0 && rng.rand < 0.0001 && (rare_left -= 1)
  html = "<div>#{ERB::Util.html_escape(text)}</div>"
  if rng.rand < 0.03
    target = (members[m[:channel_id]] - [ m[:user_id] ]).sample(random: rng)
    if target
      name = users.find { |u| u.id == target }.name
      span = %(<span class="mention">@#{name}</span>)
      html = %(<div><action-text-attachment content-type="text/x-mention" content="#{ERB::Util.html_escape(span)}"></action-text-attachment> #{ERB::Util.html_escape(text)}</div>)
      text = "@#{name} #{text}"
      mention_rows << { message_id: m[:id], user_id: target, created_at: m[:created_at], updated_at: m[:created_at] }
    end
  end
  edited_at = (m[:created_at] + rng.rand(60..600) if rng.rand < 0.02)
  edit_rows << { message_id: m[:id], edited_at: edited_at, created_at: edited_at, updated_at: edited_at } if edited_at
  message_rows << { id: m[:id], channel_id: m[:channel_id], user_id: m[:user_id], thread_root_id: m[:root],
    plain_text: text, edited_at: edited_at, created_at: m[:created_at], updated_at: edited_at || m[:created_at] }
  rich_rows << { record_type: "Message", record_id: m[:id], name: "content", body: html,
    created_at: m[:created_at], updated_at: m[:created_at] }
end
insert.(Message, message_rows)
# The ids above were set by hand, so on PostgreSQL the sequence is still at 1
ActiveRecord::Base.connection.reset_pk_sequence!("messages") if ActiveRecord::Base.connection.respond_to?(:reset_pk_sequence!)
insert.(ActionText::RichText, rich_rows)
insert.(Mention, mention_rows)
insert.(MessageEdit, edit_rows)
# The text before each edit, as MessageEditService keeps it
edit_ids = MessageEdit.where(message_id: edit_rows.map { |r| r[:message_id] }).pluck(:id, :message_id, :edited_at)
insert.(ActionText::RichText, edit_ids.map { |id, _, at|
  { record_type: "MessageEdit", record_id: id, name: "content", body: "<div>#{sentence.()}</div>", created_at: at, updated_at: at }
})
log.("#{message_rows.size} messages (#{replies.size} replies), #{mention_rows.size} mentions, #{edit_rows.size} edits")

emojis = %w[👍 🎉 😂 ❤️ 👀 🚀 ✅ 🙏]
reaction_rows = all.select { rng.rand < 0.1 }.flat_map do |m|
  Array.new(rng.rand(1..5)) do
    { message_id: m[:id], user_id: members[m[:channel_id]].sample(random: rng), emoji: emojis.sample(random: rng),
      created_at: m[:created_at], updated_at: m[:created_at] }
  end
end.uniq { |r| r.values_at(:message_id, :user_id, :emoji) }
insert.(Reaction, reaction_rows)

author_of = roots.to_h { |m| [ m[:id], m[:user_id] ] }
insert.(ThreadParticipation, replies.group_by { |r| r[:root] }.flat_map { |root_id, rs|
  ([ author_of[root_id] ] + rs.map { |r| r[:user_id] }).uniq.map do |uid|
    { root_message_id: root_id, user_id: uid, last_read_at: now, created_at: rs.first[:created_at], updated_at: rs.first[:created_at] }
  end
})
conn = ActiveRecord::Base.connection
conn.execute(<<~SQL)
  UPDATE messages SET replies_count = (SELECT COUNT(*) FROM messages r WHERE r.thread_root_id = messages.id)
  WHERE id IN (SELECT DISTINCT thread_root_id FROM messages WHERE thread_root_id IS NOT NULL)
SQL
conn.execute(<<~SQL)
  UPDATE channels SET last_message_at = (SELECT MAX(created_at) FROM messages m WHERE m.channel_id = channels.id)
  WHERE organization_id = #{org.id}
SQL
log.("#{reaction_rows.size} reactions, threads counted")

# Files: random bytes (they don't compress, like photos and PDFs), ten at the
# limit and the rest spread around the average that makes FILES_BYTES, one
# per message
max = ApplicationConstants::MAX_FILE_SIZE
average = (FILES_BYTES - 10 * max) / [ FILES - 10, 1 ].max
sizes = Array.new([ FILES, 10 ].min, max) + Array.new([ FILES - 10, 0 ].max) { rng.rand(20_000..[ 2 * average - 20_000, 20_001 ].max) }
samples = []
file_messages = 0
types = [ [ "png", "image/png" ], [ "jpg", "image/jpeg" ], [ "pdf", "application/pdf" ], [ "zip", "application/zip" ] ]
sizes.each_slice(1).with_index do |slice, i|
  cid = channel_ids[i % channel_ids.size]
  author = User.find(members[cid].sample(random: rng))
  figures = slice.each_with_index.map do |size, j|
    ext, type = types[(i + j) % types.size]
    bytes = rng.bytes(size)
    blob = Tempfile.create([ "drill", ".#{ext}" ]) do |tmp|
      tmp.binmode
      tmp.write(bytes)
      tmp.flush
      tmp.rewind
      file = ActionDispatch::Http::UploadedFile.new(tempfile: tmp, filename: "file-#{i}-#{j}.#{ext}", type: type)
      OrganizationFileUpload.call(file: file, organization: org, user: author)
    end
    url = PresignedUrlService.generate_for_blob(blob: blob, wait_for_upload: true)&.dig(:url)
    attributes = { contentType: type, filename: blob.filename.to_s, filesize: size, href: url, url: url, sgid: blob.attachable_sgid }
    samples << { channel_id: cid, blob_id: blob.id, blob_key: blob.key, byte_size: size, sha256: Digest::SHA256.hexdigest(bytes) } if size == max || rng.rand < 0.01
    %(<figure data-trix-attachment="#{ERB::Util.html_escape(attributes.to_json)}" data-trix-content-type="#{type}" class="attachment attachment--file"></figure>)
  end
  message = Message.create!(user: author, channel: Channel.find(cid), content: "<div>#{sentence.()}</div>#{figures.join}")
  samples.each { |s| s[:message_id] ||= message.id if s[:channel_id] == cid }
  file_messages += 1
  log.("#{samples.size} sampled, #{file_messages} file messages") if (file_messages % 250).zero?
end
log.("#{sizes.size} files (#{sizes.sum / 1024 / 1024} MB) in #{file_messages} messages")

# Bots with tokens, each in the first two channels
bots = Array.new(3) do |i|
  bot = Bot.build_for(organization: org, created_by: owner, name: "Drill Bot #{i + 1}")
  bot.save!
  OrganizationMembership.find_or_create_by!(organization: org, user: bot.user) { |m| m.role = "member" }
  channel_ids.first(2).each { |cid| ChannelMembership.find_or_create_by!(channel_id: cid, user: bot.user) }
  { name: bot.name, user_id: bot.user_id, token: bot.token }
end

# Two-factor sign-in for users 2-4
two_factor = users[1, 3].map do |user|
  user.start_two_factor_setup!
  user.enable_two_factor!(ROTP::TOTP.new(user.otp_secret).now) or abort "drill_seed: could not turn on two-factor for #{user.email}"
  { email: user.email, otp_secret: user.otp_secret }
end

push = users[4, 3].map do |user|
  endpoint = "https://push.example.test/drill/#{SecureRandom.hex(8)}"
  # Made in a signed-in session, as the app makes every one: the daily
  # expired-session cleanup deletes one without a session (PCORE-742)
  session = Session.create!(user: user, user_agent: "drill", ip_address: "127.0.0.1", last_seen_at: Time.current)
  PushSubscription.create!(user: user, session: session, endpoint: endpoint, p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    auth: "tBHItJI5svbpez7KI4CCXg", user_agent: "drill")
  { email: user.email, endpoint: endpoint }
end

tables = conn.tables - %w[ar_internal_metadata schema_migrations]
counts = tables.sort.to_h { |t| [ t, conn.select_value("SELECT COUNT(*) FROM #{conn.quote_table_name(t)}").to_i ] }
File.write(manifest_path, JSON.pretty_generate(
  password: PASSWORD, organization_id: org.id, owner: owner.email, member: users.last.email, rare_word: RARE_WORD,
  rare_count: Message.where("plain_text LIKE ?", "%#{RARE_WORD}%").count,
  bots: bots, two_factor: two_factor, push: push, files: samples.select { |s| s[:message_id] }, counts: counts
))
log.("done: #{Message.count} messages, #{ActiveStorage::Blob.count} blobs, #{Bot.count} bots; manifest #{manifest_path}")
