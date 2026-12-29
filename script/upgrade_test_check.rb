# Checks an upgraded database for bin/upgrade-test (PCORE-503). It runs under
# `bin/rails runner` with the new code, against the database that
# script/upgrade_test_seed.rb seeded with the old release, while that new code
# also serves it on UPGRADE_TEST_URL:
#
#   UPGRADE_TEST_MANIFEST=/tmp/x/manifest.json UPGRADE_TEST_URL=http://127.0.0.1:4123 \
#     UPGRADE_TEST_FROM=v0.1.2 bin/rails runner /path/to/script/upgrade_test_check.rb
#
# UPGRADE_TEST_FROM (the release seeded) is optional: from a release tag it
# also checks the migration counts UPGRADING.md and CHANGELOG.md give.
#
# Prints one line per check (PASS/FAIL) and exits non-zero if any failed.

require "digest"
require "json"
require "net/http"
require "rotp"

manifest = JSON.parse(File.read(ENV.fetch("UPGRADE_TEST_MANIFEST")))
BASE_URL = URI(ENV.fetch("UPGRADE_TEST_URL"))
PASSWORD = manifest.fetch("password")
USER_AGENT = manifest.fetch("user_agent")
connection = ActiveRecord::Base.connection
@failures = 0

def check(name)
  detail = yield
  puts "PASS #{name}#{" (#{detail})" if detail.is_a?(String)}"
rescue StandardError => e
  @failures += 1
  puts "FAIL #{name}: #{e.message}"
end

def expect!(condition, message)
  raise message unless condition
end

# A tiny browser: keeps cookies, follows redirects on GET, sends the CSRF
# token from the last HTML page it saw.
class Client
  attr_reader :csrf_token

  def initialize
    @cookies = {}
  end

  def get(path, follow: true, limit: 5, accept: nil)
    req = Net::HTTP::Get.new(path)
    req["Accept"] = accept if accept
    response = request(req)
    if follow && response.is_a?(Net::HTTPRedirection) && limit.positive?
      location = URI.join(BASE_URL, response["location"])
      raise "redirected off the app to #{location}" unless location.host == BASE_URL.host && location.port == BASE_URL.port
      return get(location.request_uri, follow: true, limit: limit - 1)
    end
    if response["content-type"].to_s.start_with?("text/html")
      token = response.body[/<meta name="csrf-token" content="([^"]+)"/, 1]
      @csrf_token = CGI.unescapeHTML(token) if token
    end
    response
  end

  def json(path)
    response = get(path, follow: false, accept: "application/json")
    raise "GET #{path} answered #{response.code}" unless response.code == "200"
    JSON.parse(response.body)
  end

  def post_json(path, body)
    req = Net::HTTP::Post.new(path)
    req["Content-Type"] = "application/json"
    req["Accept"] = "application/json"
    req["X-CSRF-Token"] = csrf_token if csrf_token
    req.body = JSON.generate(body)
    response = request(req)
    [ response, (JSON.parse(response.body) rescue {}) ]
  end

  # Password, then a code if the account asks for one. Returns the JSON of the
  # last step.
  def log_in(email, otp_secret: nil)
    get("/login")
    raise "no CSRF token on /login" unless csrf_token
    response, body = post_json("/login", session: { email: email, password: PASSWORD })
    raise "password step answered #{response.code}: #{body}" unless response.code == "200" && body["success"]
    if body["two_factor_required"]
      raise "asked for a code, but no secret to make one" unless otp_secret
      # One step ahead: the code of the current step may already be used up,
      # and a replayed step is refused. The app allows 30 seconds of drift.
      code = ROTP::TOTP.new(otp_secret).at(Time.current + 30)
      response, body = post_json("/login/two-factor", otp_code: code)
      raise "code step answered #{response.code}: #{body}" unless response.code == "200" && body["success"]
    elsif otp_secret
      raise "two-factor sign-in is on, but the password alone signed in"
    end
    body
  end

  private

  def request(req)
    req["User-Agent"] = USER_AGENT
    req["Cookie"] = @cookies.map { |k, v| "#{k}=#{v}" }.join("; ") if @cookies.any?
    response = Net::HTTP.start(BASE_URL.host, BASE_URL.port, read_timeout: 30) { |http| http.request(req) }
    Array(response.get_fields("set-cookie")).each do |cookie|
      name, value = cookie.split(";", 2).first.split("=", 2)
      @cookies[name] = value
    end
    response
  end
end

MOVED_TABLES = { "channel_canvases" => "channel_documents", "channel_canvas_revisions" => "channel_document_revisions" }.freeze

check "row counts kept in every table" do
  before = manifest.fetch("counts")
  # Moved from SQLite (bin/upgrade-test sqlite-to-pg): message search's FTS5
  # table and its shadow tables are SQLite's; PostgreSQL indexes messages instead
  before = before.reject { |table, _| table.start_with?(Message::TextSearchIndex::TABLE) } if connection.adapter_name == "PostgreSQL"
  # Canvases became documents (PCORE-849): their rows are in the new tables
  before = before.transform_keys { |table| MOVED_TABLES.fetch(table, table) }
  missing = before.keys.reject { |table| connection.table_exists?(table) }
  expect!(missing.empty?, "tables gone: #{missing.join(", ")}")
  changes = before.filter_map do |table, count|
    now = connection.select_value("SELECT COUNT(*) FROM #{connection.quote_table_name(table)}").to_i
    [ table, count, now ] unless now == count
  end
  lost = changes.select { |_, count, now| now < count }
  expect!(lost.empty?, "rows lost: #{lost.map { |t, c, n| "#{t} #{c} -> #{n}" }.join(", ")}")
  "#{before.size} tables, #{before.values.sum} rows#{"; grew: #{changes.map { |t, c, n| "#{t} #{c} -> #{n}" }.join(", ")}" if changes.any?}"
end

check "the canvas tables are gone, moved into the document tables" do
  next "not in the old release" unless manifest.fetch("counts").key?("channel_canvases")

  left = MOVED_TABLES.keys.select { |table| connection.table_exists?(table) }
  expect!(left.empty?, "still there: #{left.join(", ")}")
  MOVED_TABLES.keys.join(", ")
end

scheduled = manifest.fetch("scheduled_messages", [])
check "pending scheduled messages kept" do
  next "not in the old release" if scheduled.empty?

  alice_id = manifest.dig("users", "alice", "id")
  scheduled.each do |seeded|
    record = ScheduledMessage.find_by(id: seeded["id"])
    expect!(record, "scheduled message #{seeded["id"]} is gone")
    expect!(record.pending?, "#{record.id} is no longer pending (sent_at #{record.sent_at.inspect}, cancelled_at #{record.cancelled_at.inspect})")
    expect!(record.content.to_s == seeded["content"], "#{record.id}'s content is #{record.content.to_s.inspect}")
    expect!(record.send_at.iso8601(6) == seeded["send_at"], "#{record.id}'s send_at moved to #{record.send_at.iso8601(6)}")
    # Rows from before v0.1.31 get no thread and stay channel-only
    expect!(record.thread_root_id == seeded["thread_root_id"], "#{record.id}'s thread_root_id is #{record.thread_root_id.inspect}, not #{seeded["thread_root_id"].inspect}")
    expect!(record.also_in_channel == seeded["also_in_channel"], "#{record.id}'s also_in_channel is #{record.also_in_channel.inspect}")
  end
  ids = ScheduledMessage.pending.where(user_id: alice_id).pluck(:id)
  missing = scheduled.map { |seeded| seeded["id"] } - ids
  expect!(missing.empty?, "#{missing} not in Alice's pending ones #{ids}")
  "#{scheduled.size} (#{scheduled.count { |seeded| seeded["thread_root_id"] }} in a thread)"
end

saved_message = manifest["saved_message"]
check "saved message kept, in progress" do
  next "not in the old release" unless saved_message

  record = SavedMessage.find_by(id: saved_message["id"])
  expect!(record, "saved message #{saved_message["id"]} is gone")
  expect!(record.user_id == saved_message["user_id"] && record.message_id == saved_message["message_id"],
    "#{record.id} is user #{record.user_id}, message #{record.message_id}")
  # Saves from before v0.1.32 (PCORE-817) have no completed_at and stay in progress
  expect!(record.completed_at.nil?, "#{record.id}'s completed_at is #{record.completed_at.inspect}") if record.has_attribute?(:completed_at)
  nil
end

check "existing channels keep join and leave lines on" do
  next "not in this release" unless Channel.column_names.include?("join_leave_messages_enabled")

  # Channels from before v0.1.33 (PCORE-825) default to posting "Bo joined"
  off = Channel.where.not(join_leave_messages_enabled: true).pluck(:id)
  expect!(off.empty?, "channels #{off} came out with join_leave_messages_enabled false or null")
  seeded = manifest.fetch("channels").values.compact
  expect!(Channel.where(id: seeded).count == seeded.size, "some seeded channels #{seeded} are gone")
  "#{Channel.count} channels"
end

check "existing memberships come out open (closed_at null)" do
  next "not in this release" unless ChannelMembership.column_names.include?("closed_at")

  # Memberships from before v0.1.34 (PCORE-827) are open: every DM stays in the sidebar
  closed = ChannelMembership.where.not(closed_at: nil).pluck(:id)
  expect!(closed.empty?, "memberships #{closed} came out with closed_at set")
  dms = manifest.fetch("channels").values_at("dm", "group_dm")
  open = ChannelMembership.where(channel_id: dms, closed_at: nil).count
  expect!(open == 5, "#{open} open memberships in the DM and group DM instead of 5")
  "#{ChannelMembership.count} memberships"
end

check "no pending migrations (parletto:doctor)" do
  output = `bin/rails parletto:doctor 2>&1`
  line = output.lines.find { |l| l.include?("Migrations") }
  expect!(line, "doctor printed no Migrations line:\n#{output}")
  expect!(line.include?("OK"), line.strip)
  line.strip.squeeze(" ")
end

check "every migration in db/migrate applied" do
  files = Dir[Rails.root.join("db/migrate/*.rb")].map { |path| File.basename(path)[/\A\d+/] }
  applied = connection.select_values("SELECT version FROM schema_migrations").map(&:to_s)
  missing = files - applied
  expect!(missing.empty?, "not applied: #{missing.sort.join(", ")}")
  expect!(applied.include?("20261119213000") && connection.column_exists?(:organization_invitations, :emailed),
    "20261119213000 add_emailed_to_organization_invitations is not in")
  ran = (files - manifest.fetch("migrations", files)).size
  "#{files.size} migrations, #{ran} ran in this upgrade, newest #{files.max}"
end

# Each UPGRADING.md version note from the release seeded on ("### v0.1.2 →
# v0.1.3"), and the CHANGELOG.md section of its target when that gives a count,
# against the migrations that the two tags' db/migrate differ by. The notes'
# counts plus the migrations since the newest tag are the ones this upgrade ran.
# The newest note's target may not be tagged yet (the release being cut, as
# CONTRIBUTING.md → Releasing runs this before tagging): it is this checkout.
check "UPGRADING.md and CHANGELOG.md give the right migration count" do
  from = ENV["UPGRADE_TEST_FROM"].to_s
  next "not upgrading from a release tag" unless from.match?(/\Av\d+\.\d+\.\d+\z/)

  upgrading = File.read(Rails.root.join("UPGRADING.md"), encoding: "UTF-8")
  changelog = File.read(Rails.root.join("CHANGELOG.md"), encoding: "UTF-8")
  notes = upgrading.scan(/^### (v\d+\.\d+\.\d+) → (v\d+\.\d+\.\d+)\n\n(.*)$/)
  chain = notes.drop_while { |older, _, _| older != from }
  next "no version note from #{from}" if chain.empty?

  tag_migrations = lambda do |tag|
    tag = "HEAD" if tag == chain.last[1] && !system("git", "-C", Rails.root.to_s, "rev-parse", "-q", "--verify", "#{tag}^{commit}", out: File::NULL)
    listing = `git -C #{Rails.root} ls-tree --name-only #{tag} db/migrate/`
    expect!($?.success?, "git ls-tree #{tag} failed")
    listing.lines.map { |path| File.basename(path)[/\A\d+/] }.compact
  end
  documented_count = lambda do |text|
    case text
    when /(\d+) new migrations?\b/, /runs (\d+) migrations?\b/, /(\d+) migrations run on the first boot/ then $1.to_i
    when /\b(?:It has no|No) migrations\b/, /runs no migrations\b/ then 0
    end
  end

  wrong = []
  spans = chain.map do |older, newer, note|
    count = (tag_migrations.(newer) - tag_migrations.(older)).size
    said = documented_count.(note)
    wrong << "UPGRADING.md's #{older} → #{newer} note says #{said.inspect}, but #{count} migrations differ" unless said == count
    section = changelog[/^## \[#{Regexp.escape(newer.delete_prefix("v"))}\].*?(?=^## \[)/m].to_s
    said = documented_count.(section[/^(?!- ).*migration.*$/])
    wrong << "CHANGELOG.md's #{newer} section says #{said}, but #{count} migrations differ" unless said.nil? || said == count
    "#{older} → #{newer} #{count}"
  end

  files = Dir[Rails.root.join("db/migrate/*.rb")].map { |path| File.basename(path)[/\A\d+/] }
  ran = (files - manifest.fetch("migrations")).size
  unreleased = (files - tag_migrations.(chain.last[1])).size
  documented = spans.sum { |span| span[/\d+\z/].to_i }
  wrong << "#{ran} migrations ran, but the notes give #{documented} and #{unreleased} are newer than #{chain.last[1]}" unless ran == documented + unreleased
  expect!(wrong.empty?, wrong.join("; "))
  "#{spans.join(", ")}#{"; #{unreleased} unreleased" if unreleased.positive?}"
end

check "duplicate channel name renamed, not lost" do
  next "the old release already refused them" unless manifest["features"].include?("duplicate_channel_names")

  names = Channel.where(id: manifest.dig("channels").values_at("design", "design_dup")).pluck(:name)
  expect!(names.size == 2, "found #{names.size} of the 2 design channels")
  expect!(names.map(&:downcase).uniq.size == 2, "names still collide: #{names.inspect}")
  names.sort.join(", ")
end

check "read points kept" do
  alice_id = manifest.dig("users", "alice", "id")
  membership = ChannelMembership.find_by!(channel_id: manifest.dig("channels", "town_square"), user_id: alice_id)
  expect!(membership.last_read_at.iso8601(6) == manifest.dig("read_points", "alice_town_square_last_read_at"), "channel read point moved to #{membership.last_read_at.iso8601(6)}")
  participation = ThreadParticipation.find_by!(root_message_id: manifest.dig("thread", "root_id"), user_id: alice_id)
  expect!(participation.last_read_at.iso8601(6) == manifest.dig("read_points", "alice_thread_last_read_at"), "thread read point moved")
  nil
end

alice = Client.new
canvas = manifest["canvas"]
check "the canvas is the town square's \"Canvas\" document, with its versions and text" do
  next "not in the old release" unless canvas

  document = ChannelDocument.find_by(id: canvas["id"])
  expect!(document, "document #{canvas["id"]} is missing")
  expect!(document.channel_id == canvas["channel_id"] && document.title == "Canvas",
    "#{document.id} is #{document.title.inspect} in channel #{document.channel_id}")
  expect!(document.lock_version == canvas["version"] && document.last_edited_by_id == canvas["last_edited_by_id"],
    "#{document.id} is at version #{document.lock_version}, last edited by #{document.last_edited_by_id}")
  expect!(document.revisions.order(:version).pluck(:id) == canvas["revision_ids"], "revisions #{document.revisions.pluck(:id)}")
  expect!(document.body.to_plain_text.include?("step 2"), "body is #{document.body.to_s.inspect}")
  expect!(document.revisions.order(:version).first.body.to_plain_text.include?("Upgrade runbook"), "first revision lost its text")
  nil
end

check "member logs in over HTTP" do
  alice.log_in(manifest.dig("users", "alice", "email"))
  current = alice.json("/api/v1/users/current")
  email = current["email"] || current.dig("user", "email")
  expect!(email == manifest.dig("users", "alice", "email"), "users/current is #{email.inspect}")
  nil
end

check "API lists the channels" do
  channels = alice.json("/api/v1/channels").fetch("channels")
  ids = channels.map { |c| c["id"] }
  wanted = manifest.fetch("channels").values_at("town_square", "design", "secret")
  expect!((wanted - ids).empty?, "missing channel ids #{wanted - ids} in #{ids}")
  # Channel details' "Show when people join or leave" is on (PCORE-825)
  off = channels.select { |c| c.key?("join_leave_messages_enabled") && c["join_leave_messages_enabled"] != true }.map { |c| c["id"] }
  expect!(off.empty?, "channels #{off} list join_leave_messages_enabled off")
  "#{ids.size} channels"
end

check "API lists the DM and group DM" do
  ids = alice.json("/api/v1/channels/direct_messages").fetch("channels").map { |c| c["id"] }
  wanted = manifest.fetch("channels").values_at("dm", "group_dm")
  expect!((wanted - ids).empty?, "missing DM ids #{wanted - ids} in #{ids}")
  nil
end

check "API reads the canvas, now a document, on the documents and legacy canvas routes" do
  next "not in the old release" unless canvas

  documents = alice.json("/api/v1/channels/#{canvas["channel_id"]}/documents").fetch("documents")
  expect!(documents.map { |d| [ d["id"], d["title"] ] } == [ [ canvas["id"], "Canvas" ] ], "documents are #{documents}")
  legacy = alice.json("/api/v1/channels/#{canvas["channel_id"]}/canvas").fetch("canvas")
  expect!(legacy["version"] == canvas["version"] && legacy["body"].include?("<strong>step 2</strong>"), "canvas is #{legacy}")
  revisions = alice.json("/api/v1/channels/#{canvas["channel_id"]}/documents/#{canvas["id"]}/revisions").fetch("revisions")
  expect!(revisions.map { |r| r["version"] } == [ 2, 1 ], "revisions are #{revisions}")
  nil
end

check "API returns the thread replies" do
  thread = manifest.fetch("thread")
  body = alice.json("/api/v1/channels/#{thread["channel_id"]}/messages/#{thread["root_id"]}/thread")
  ids = body.fetch("replies").map { |m| m["id"] }
  expect!(ids.sort == thread["reply_ids"].sort, "replies #{ids} instead of #{thread["reply_ids"]}")
  reactions = Reaction.where(message_id: thread["root_id"]).count
  expect!(reactions == manifest["reactions_on_root"], "#{reactions} reactions on the root instead of #{manifest["reactions_on_root"]}")
  "#{ids.size} replies"
end

check "API lists the scheduled messages (Drafts page's Scheduled tab)" do
  next "not in the old release" if scheduled.empty?

  listed = alice.json("/api/v1/scheduled_messages").fetch("scheduled_messages")
  scheduled.each do |seeded|
    json = listed.find { |s| s["id"] == seeded["id"] }
    expect!(json, "scheduled message #{seeded["id"]} is not in #{listed.map { |s| s["id"] }}")
    expect!(json["content"] == seeded["content"], "#{seeded["id"]}'s content is #{json["content"].inspect}")
    expect!(json["thread_root_id"] == seeded["thread_root_id"] && json["also_in_channel"] == seeded["also_in_channel"],
      "#{seeded["id"]} has thread_root_id #{json["thread_root_id"].inspect}, also_in_channel #{json["also_in_channel"].inspect}")
  end
  "#{listed.size} listed"
end

check "API lists the saved message as in progress (Saved page)" do
  next "not in the old release" unless saved_message

  message_id = saved_message["message_id"]
  body = alice.json("/api/v1/saved_messages?status=in_progress")
  json = body.fetch("saved_messages").find { |s| s["id"] == saved_message["id"] }
  expect!(json && json["message_id"] == message_id, "saved message #{saved_message["id"]} is not in #{body["saved_messages"].map { |s| s["id"] }}")
  expect!(json["completed_at"].nil?, "its completed_at is #{json["completed_at"].inspect}")
  expect!(body.fetch("message_ids").include?(message_id), "message_ids #{body["message_ids"]} lack #{message_id}")
  completed = alice.json("/api/v1/saved_messages?status=completed").fetch("saved_messages").map { |s| s["id"] }
  expect!(completed.empty?, "Completed lists #{completed}")
  nil
end

manifest.fetch("files").each do |file|
  check "#{file["filename"]} downloads with the same bytes" do
    message = alice.json("/api/v1/channels/#{file["channel_id"]}/messages").fetch("messages").find { |m| m["id"] == file["message_id"] }
    expect!(message, "message #{file["message_id"]} is not in the channel's messages")
    path = JSON.generate(message)[%r{/uploads/#{Regexp.escape(file["blob_key"])}}]
    expect!(path, "message JSON has no /uploads/ link to #{file["blob_key"]}")
    response = alice.get(path)
    expect!(response.code == "200", "GET #{path} answered #{response.code}")
    digest = Digest::SHA256.hexdigest(response.body)
    expect!(digest == file["sha256"], "got #{response.body.bytesize} bytes with another SHA-256")
    "#{response.body.bytesize} bytes"
  end
end

check "pending invitation kept, emailed unknown (members page: Invited)" do
  invitation = manifest.fetch("invitation")
  emailed = connection.select_value(
    "SELECT emailed FROM organization_invitations WHERE id = #{Integer(invitation["id"])}"
  )
  expect!(emailed.nil?, "organization_invitations.emailed is #{emailed.inspect} on the upgraded row, not NULL")
  olive = Client.new
  olive.log_in(manifest.dig("users", "olive", "email"))
  body = olive.json("/api/v1/organizations/#{manifest.fetch("organization_id")}/members")
  json = body.fetch("pending_invitations").find { |i| i["id"] == invitation["id"] }
  expect!(json, "invitation #{invitation["id"]} is not in pending_invitations")
  expect!(json["email"] == invitation["email"], "email is #{json["email"].inspect}")
  # OrganizationSettingsMembersPage says "Invited <date>" for null, "Sent" for true
  expect!(json.key?("emailed") && json["emailed"].nil?, "emailed is #{json.fetch("emailed", "missing").inspect}, not null")
  "emailed: null"
end

check "page's bundles, stylesheets, service worker and manifest load" do
  html = alice.get("/").body
  paths = html.scan(%r{(?:src|href)="(/(?:vite/)?assets/[^"?]+)}).flatten.uniq
  bundles = paths.select { |path| path.start_with?("/vite/assets/") && path.end_with?(".js") }
  expect!(bundles.any?, "the page references no /vite/assets/*.js bundle: #{paths.inspect}")
  expect!(paths.any? { |path| path.end_with?(".css") }, "the page references no stylesheet: #{paths.inspect}")
  types = { ".js" => %r{\A(text|application)/javascript}, ".css" => %r{\Atext/css} }
  paths.each do |path|
    response = alice.get(path, follow: false)
    expect!(response.code == "200", "GET #{path} answered #{response.code}")
    wanted = types[File.extname(path)]
    expect!(wanted.nil? || response["content-type"].to_s.match?(wanted), "#{path} is #{response["content-type"]}")
    expect!(response.body.bytesize.positive?, "#{path} is empty")
  end
  worker = alice.get("/service-worker.js", follow: false)
  expect!(worker.code == "200" && worker["content-type"].to_s.match?(types[".js"]),
    "service worker answered #{worker.code} #{worker["content-type"]}")
  manifest_response = alice.get("/site.webmanifest", follow: false)
  expect!(manifest_response.code == "200", "manifest answered #{manifest_response.code}")
  icons = JSON.parse(manifest_response.body).fetch("icons")
  icons.map { |icon| icon["src"] }.uniq.each do |src|
    code = alice.get(src, follow: false).code
    expect!(code == "200", "manifest icon #{src} answered #{code}")
  end
  "#{paths.size} assets, bundle #{bundles.find { |path| path.include?("react") } || bundles.first}"
end

check "files stay private to their channels" do
  bob = Client.new
  bob.log_in(manifest.dig("users", "bob", "email"))
  manifest.fetch("files").each do |file|
    response = bob.get("/uploads/#{file["blob_key"]}", follow: false)
    expect!(response.code == "404", "a non-member got #{response.code} for #{file["filename"]}")
  end
  nil
end

check "push subscription kept" do
  endpoint = manifest["push_endpoint"]
  alice_id = manifest.dig("users", "alice", "id")
  if endpoint
    # The daily expired-session cleanup runs first, as it would at 3am UTC
    # with this puma up (PCORE-737): it keeps a subscription whose session
    # is still signed in.
    CleanupExpiredSessionsJob.perform_now
    expect!(PushSubscription.exists?(user_id: alice_id, endpoint: endpoint), "subscription gone")
    nil
  else
    # Not in the old release: subscribe now, which needs the new table
    response, body = alice.post_json("/api/v1/push_subscriptions", push_subscription: {
      endpoint: "https://push.example.test/after-upgrade", keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" }
    })
    expect!(response.code == "201", "subscribing answered #{response.code}: #{body}")
    "not in the old release; subscribed after the upgrade"
  end
end

check "two-factor user logs in with password and code" do
  email = manifest.fetch("two_factor_user")
  user = User.find_by!(email: email)
  detail = nil
  unless manifest["features"].include?("two_factor")
    # Not in the old release: turn it on through the API, as Settings does
    setup = Client.new
    setup.log_in(email)
    response, body = setup.post_json("/api/v1/users/current/two_factor/setup", {})
    expect!(response.code == "200", "setup answered #{response.code}: #{body}")
    response, body = setup.post_json("/api/v1/users/current/two_factor",
      otp_code: ROTP::TOTP.new(body.fetch("secret")).now, current_password: PASSWORD)
    expect!(response.code == "200", "turning it on answered #{response.code}: #{body}")
    detail = "not in the old release; turned on after the upgrade"
  end
  user.reload
  expect!(user.two_factor_enabled?, "two-factor sign-in is off for #{email}")
  Client.new.log_in(email, otp_secret: user.otp_secret)
  detail
end

exit(@failures.zero? ? 0 : 1)
