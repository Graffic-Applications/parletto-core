# Seeds a small but realistic organization for bin/upgrade-test (PCORE-503),
# with the code of the release being upgraded from. It runs under
# `bin/rails runner` in that release's checkout, so it only uses what every
# release has and checks for the rest (pins, bookmarks, saved messages,
# two-factor sign-in, Web Push, scheduled messages) before seeding it.
#
#   UPGRADE_TEST_MANIFEST=/tmp/x/manifest.json bin/rails runner /path/to/script/upgrade_test_seed.rb
#
# The manifest records what was seeded (ids, emails, the password, the file's
# SHA-256, row counts per table) for script/upgrade_test_check.rb.
# Messages are created through the models, so their callbacks (unread counts,
# thread participations, Action Text embeds) run as they would in the app.
# Files go through the release's own upload endpoint, so their blob keys and
# storage keys are laid out the way that release lays them out.

require "action_dispatch/testing/integration"
require "digest"
require "json"

manifest_path = ENV.fetch("UPGRADE_TEST_MANIFEST")
abort "upgrade_test_seed: the database already has an organization; start from a fresh one" if Organization.exists?

PASSWORD = "upgrade-test-password-1".freeze
USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36".freeze

connection = ActiveRecord::Base.connection
has_table = ->(name) { connection.table_exists?(name) }
user_columns = User.column_names
features = []

organization = Organization.create!(name: "Upgrade Test", slug: "upgrade-test")
users = {
  olive: [ "Olive Owner", "olive@upgrade.test", "owner" ],
  alice: [ "Alice Member", "alice@upgrade.test", "member" ],
  tara: [ "Tara Twofactor", "tara@upgrade.test", "member" ],
  bob: [ "Bob Member", "bob@upgrade.test", "member" ]
}.transform_values do |name, email, role|
  user = User.create!(name: name, email: email, password: PASSWORD, password_confirmation: PASSWORD,
    last_organization: organization)
  OrganizationMembership.create!(organization: organization, user: user, role: role)
  user
end
olive, alice, tara, bob = users.values_at(:olive, :alice, :tara, :bob)

# Two-factor sign-in, if this release has it: Tara's secret is stored the way
# the app stores it (encrypted), so the check logs in with a code from it.
two_factor_seeded = user_columns.include?("otp_secret") && tara.respond_to?(:start_two_factor_setup!)
if two_factor_seeded
  tara.start_two_factor_setup!
  tara.enable_two_factor!(ROTP::TOTP.new(tara.otp_secret).now) or abort "upgrade_test_seed: could not turn on two-factor sign-in"
  features << "two_factor"
end

channel = ->(name, kind, members) do
  record = Channel.create!(organization: organization, name: name, kind: kind, created_by: olive)
  members.each { |user| ChannelMembership.create!(channel: record, user: user) }
  record
end
town_square = channel.call("town-square", :public_channel, users.values)
# Names become unique per organization, ignoring case, in v0.1.3: the
# migration renames the later one to "Design (2)". Releases with that rule
# refuse the second one.
design = channel.call("design", :public_channel, [ olive, alice ])
design_dup = if Channel.new(organization: organization, name: "Design", kind: :public_channel).valid?
  channel.call("Design", :public_channel, [ olive, bob ]).tap { features << "duplicate_channel_names" }
end
secret = channel.call("secret-plans", :private_channel, [ olive, alice, tara ])
dm = Channel.find_or_create_dm([ olive.id, alice.id ], organization)
group_dm = Channel.find_or_create_dm([ olive.id, alice.id, bob.id ], organization)
abort "upgrade_test_seed: could not create the DMs" unless dm && group_dm

post = ->(user, in_channel, html, thread_root: nil) do
  Message.create!(user: user, channel: in_channel, content: html, thread_root: thread_root)
end

post.call(olive, town_square, "<div>Welcome to the upgrade test</div>")
root = post.call(olive, town_square, "<div>A thread about the <strong>upgrade</strong></div>")
replies = [
  post.call(alice, town_square, "<div>First reply</div>", thread_root: root),
  post.call(bob, town_square, "<div>Second reply</div>", thread_root: root),
  post.call(tara, town_square, "<div>Third reply</div>", thread_root: root)
]
mention = post.call(olive, town_square, "<div>@Alice Member please look</div>")
Mention.create!(message: mention, user: alice)
post.call(alice, design, "<div>Design notes</div>")
post.call(bob, design_dup, "<div>Other design notes</div>") if design_dup
post.call(olive, dm, "<div>Hi Alice, this is a DM</div>")
post.call(alice, dm, "<div>Hi Olive</div>")
post.call(bob, group_dm, "<div>Hello group</div>")
edited = post.call(alice, town_square, "<div>Typo heer</div>")
edited.update!(content: "<div>Typo here</div>", edited_at: Time.current)
MessageEdit.create!(message: edited, edited_at: Time.current)

[ [ alice, "👍" ], [ bob, "👍" ], [ tara, "🎉" ] ].each { |user, emoji| Reaction.create!(message: root, user: user, emoji: emoji) }

# Files go through the release's upload endpoint as Olive, then into a
# message as that release's composer sent them: a Trix attachment figure
# with the url and sgid of the upload response.
ActionController::Base.allow_forgery_protection = false
session = ActionDispatch::Integration::Session.new(Rails.application)
session.host! "localhost"
headers = { "User-Agent" => USER_AGENT }
session.post "/login", params: { session: { email: olive.email, password: PASSWORD } }, headers: headers
abort "upgrade_test_seed: login for the upload answered #{session.response.status}" unless session.response.redirect?

upload_file = ->(bytes, filename, content_type) do
  Tempfile.create([ "upgrade-test", File.extname(filename) ]) do |tmp|
    tmp.binmode
    tmp.write(bytes)
    tmp.flush
    upload = Rack::Test::UploadedFile.new(tmp.path, content_type, original_filename: filename)
    session.post "/organizations/#{organization.id}/files", params: { file: upload },
      headers: headers.merge("Accept" => "application/json")
  end
  abort "upgrade_test_seed: upload answered #{session.response.status}: #{session.response.body.first(300)}" unless session.response.status == 201
  JSON.parse(session.response.body)
end
trix_figure = ->(uploaded) do
  attributes = { contentType: uploaded["content_type"], filename: uploaded["filename"], filesize: uploaded["byte_size"],
                 href: uploaded["url"], url: uploaded["url"], sgid: uploaded["sgid"] }.compact
  %(<figure data-trix-attachment="#{ERB::Util.html_escape(attributes.to_json)}" data-trix-content-type="#{uploaded["content_type"]}" class="attachment attachment--file"></figure>)
end

# A 1x1 PNG with a random text chunk, so each run's bytes differ
png_chunk = ->(type, data) { [ data.bytesize ].pack("N") + type + data + [ Zlib.crc32(type + data) ].pack("N") }
png = "\x89PNG\r\n\x1a\n".b +
  png_chunk.call("IHDR", [ 1, 1, 8, 6, 0, 0, 0 ].pack("NNCCCCC")) +
  png_chunk.call("tEXt", "Comment\0#{SecureRandom.hex(32)}") +
  png_chunk.call("IDAT", Zlib::Deflate.deflate("\0\x7b\x23\x5e\xff".b)) +
  png_chunk.call("IEND", "")
files = [
  [ "Upgrade test file #{SecureRandom.hex(16)}\n" + ("0123456789abcdef" * 64), "upgrade-notes.txt", "text/plain", secret, "The plan, attached" ],
  [ png, "screenshot.png", "image/png", dm, "A screenshot" ]
].map do |bytes, filename, content_type, in_channel, text|
  uploaded = upload_file.call(bytes, filename, content_type)
  message = post.call(olive, in_channel, "<div>#{text}</div>#{trix_figure.call(uploaded)}")
  blob = ActiveStorage::Blob.find(uploaded.fetch("blob_id"))
  { channel_id: in_channel.id, message_id: message.id, blob_key: blob.key, filename: filename,
    byte_size: bytes.bytesize, sha256: Digest::SHA256.hexdigest(bytes) }
end
post.call(alice, secret, "<div>Got it</div>")

# Read points: Alice has read the town square up to the thread root and the
# thread itself, so both have unread messages after it.
alice_town = ChannelMembership.find_by!(channel: town_square, user: alice)
alice_town.update!(last_read_at: root.created_at, unread_count: town_square.messages.where(thread_root_id: nil).where("created_at > ?", root.created_at).count)
participation = ThreadParticipation.find_or_create_by!(root_message: root, user: alice)
participation.update!(last_read_at: replies.first.created_at)
ChannelMembership.find_by!(channel: dm, user: alice).update!(last_read_at: Time.current, unread_count: 0)

if defined?(Pin) && has_table.call("pins")
  Pin.create!(message: root, channel: town_square, pinned_by: olive)
  features << "pins"
end
if defined?(ChannelBookmark) && has_table.call("channel_bookmarks")
  ChannelBookmark.create!(channel: town_square, created_by: olive, title: "Upgrade notes", url: "https://example.com/upgrade")
  features << "bookmarks"
end
# The town square's canvas, two saves: after v0.1.35 (v0.1.36, PCORE-849) it is the
# channel's first document, titled "Canvas"
canvas = nil
if defined?(ChannelCanvas) && has_table.call("channel_canvases")
  ChannelCanvas.save_edit!(channel: town_square, user: olive, body: "<div>Upgrade runbook</div>", base_version: 0)
  canvas = ChannelCanvas.save_edit!(channel: town_square, user: alice, body: "<div>Upgrade runbook, <strong>step 2</strong></div>", base_version: 1)
  features << "canvas"
end
saved = nil
if defined?(SavedMessage) && has_table.call("saved_messages")
  saved = SavedMessage.create!(user: alice, message: root)
  features << "saved_messages"
end
# A pending invitation: whether its email went out is recorded from v0.1.3
# on, so the upgraded row has none and the members page says "Invited"
invitation = OrganizationInvitation.create!(organization: organization, invited_by: olive, email: "ivy@upgrade.test")
push_endpoint = "https://push.example.test/upgrade-test/#{SecureRandom.hex(8)}"
if defined?(PushSubscription) && has_table.call("push_subscriptions")
  # Made in a signed-in session of Alice's, as the app makes every one: the
  # daily expired-session cleanup deletes one without a session (PCORE-737)
  alice_session = Session.create!(user: alice, user_agent: USER_AGENT, ip_address: "127.0.0.1", last_seen_at: Time.current)
  PushSubscription.create!(user: alice, session: alice_session, endpoint: push_endpoint, p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    auth: "tBHItJI5svbpez7KI4CCXg", user_agent: USER_AGENT)
  features << "push_subscriptions"
end
# Alice's pending Send later messages, far enough off that none comes due
# during the run: one in the channel, and from v0.1.31 on (PCORE-804) one
# scheduled as a reply in the thread, also sent to the channel
scheduled = []
if defined?(ScheduledMessage) && has_table.call("scheduled_messages")
  scheduled << ScheduledMessage.create!(user: alice, channel: town_square,
    content: "<div>Scheduled before the upgrade</div>", send_at: 20.days.from_now)
  features << "scheduled_messages"
  if ScheduledMessage.column_names.include?("thread_root_id")
    scheduled << ScheduledMessage.create!(user: alice, channel: town_square, thread_root: root, also_in_channel: true,
      content: "<div>Scheduled thread reply before the upgrade</div>", send_at: 21.days.from_now)
    features << "scheduled_thread_replies"
  end
end

tables = connection.tables - %w[ar_internal_metadata schema_migrations]
counts = tables.sort.to_h { |table| [ table, connection.select_value("SELECT COUNT(*) FROM #{connection.quote_table_name(table)}").to_i ] }

manifest = {
  password: PASSWORD,
  user_agent: USER_AGENT,
  features: features,
  organization_id: organization.id,
  users: users.transform_values { |user| { id: user.id, email: user.email } },
  two_factor_user: tara.email,
  channels: {
    town_square: town_square.id, design: design.id, design_dup: design_dup&.id,
    secret: secret.id, dm: dm.id, group_dm: group_dm.id
  },
  thread: { channel_id: town_square.id, root_id: root.id, reply_ids: replies.map(&:id) },
  reactions_on_root: root.reactions.count,
  files: files,
  invitation: { id: invitation.id, email: invitation.email },
  read_points: { alice_town_square_last_read_at: alice_town.reload.last_read_at.iso8601(6),
                 alice_thread_last_read_at: participation.reload.last_read_at.iso8601(6) },
  push_endpoint: features.include?("push_subscriptions") ? push_endpoint : nil,
  scheduled_messages: scheduled.map do |record|
    { id: record.id, content: record.content.to_s, send_at: record.send_at.iso8601(6),
      thread_root_id: record.try(:thread_root_id), also_in_channel: record.try(:also_in_channel) || false }
  end,
  saved_message: saved && { id: saved.id, user_id: saved.user_id, message_id: saved.message_id },
  canvas: canvas && { id: canvas.id, channel_id: canvas.channel_id, version: canvas.lock_version,
                      revision_ids: canvas.revisions.order(:version).pluck(:id), last_edited_by_id: canvas.last_edited_by_id },
  migrations: connection.select_values("SELECT version FROM schema_migrations").map(&:to_s).sort,
  counts: counts
}
File.write(manifest_path, JSON.pretty_generate(manifest))
puts "Seeded #{counts.values.sum} rows in #{counts.count { |_, n| n.positive? }} tables (#{features.any? ? features.join(", ") : "no optional features"})"
